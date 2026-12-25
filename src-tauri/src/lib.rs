//! Roomwright: the app's commands. Projects are saved one JSON file each; the screens hold
//! the open project, edit it (with their own undo) and send it back to be saved. Exports
//! (PDF to scale, a picture of the plan, the room list) are written for the share sheet.

use roomwright_core::{pdf, room_list_csv, safe_id, starter, Meta, Plan, Project, Store, Unit};
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::ipc::{InvokeBody, Request};
use tauri::{Manager, State};

struct App {
    store: Mutex<Store>,
    cache: PathBuf,
}

type Res<T> = Result<T, String>;

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn new_id() -> String {
    format!("p{:x}", now_ms()) + &format!("{:04x}", (now_ms() as u64).wrapping_mul(2654435761) & 0xffff)
}

fn clean_name(s: &str, fallback: &str) -> String {
    let t: String = s.trim().chars().take(60).collect();
    if t.is_empty() { fallback.to_string() } else { t }
}

impl App {
    fn export_dir(&self) -> Res<PathBuf> {
        let d = self.cache.join("export");
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
        Ok(d)
    }
    fn get(&self, id: &str) -> Res<Project> {
        self.store.lock().unwrap().load(id).ok_or_else(|| "That plan couldn't be found.".to_string())
    }
}

/// A file name from the project name: letters, digits and dashes.
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn file_stem(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect();
    let s = s.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-");
    if s.is_empty() { "plan".into() } else { s.chars().take(40).collect() }
}

#[tauri::command]
fn list_projects(state: State<App>) -> Vec<Meta> {
    state.store.lock().unwrap().list()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewProject {
    name: String,
    starter: String,
    unit: Unit,
}

#[tauri::command]
fn create_project(state: State<App>, spec: NewProject) -> Res<Project> {
    let t = now_ms();
    let p = Project {
        id: new_id(),
        name: clean_name(&spec.name, "My home"),
        unit: spec.unit,
        plan: starter(&spec.starter),
        created_ms: t,
        updated_ms: t,
        version: 1,
    };
    state.store.lock().unwrap().save(&p).map_err(|e| e.to_string())?;
    Ok(p)
}

#[tauri::command]
fn open_project(state: State<App>, id: String) -> Res<Project> {
    state.get(&id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    id: String,
    name: String,
    unit: Unit,
    plan: Plan,
}

/// Saves the open project; answers with the cleaned plan the screens should keep.
#[tauri::command]
fn save_project(state: State<App>, project: Saved) -> Res<Project> {
    if !safe_id(&project.id) {
        return Err("bad id".into());
    }
    let store = state.store.lock().unwrap();
    let old = store.load(&project.id);
    let p = Project {
        id: project.id,
        name: clean_name(&project.name, "My home"),
        unit: project.unit,
        plan: project.plan.cleaned(),
        created_ms: old.as_ref().map(|o| o.created_ms).unwrap_or_else(now_ms),
        updated_ms: now_ms(),
        version: 1,
    };
    store.save(&p).map_err(|e| format!("Could not save: {e}"))?;
    Ok(p)
}

#[tauri::command]
fn duplicate_project(state: State<App>, id: String) -> Res<Vec<Meta>> {
    let mut p = state.get(&id)?;
    p.id = new_id();
    p.name = clean_name(&format!("{} (copy)", p.name), "My home");
    p.created_ms = now_ms();
    p.updated_ms = p.created_ms;
    let store = state.store.lock().unwrap();
    store.save(&p).map_err(|e| e.to_string())?;
    Ok(store.list())
}

#[tauri::command]
fn delete_project(state: State<App>, id: String) -> Res<Vec<Meta>> {
    let store = state.store.lock().unwrap();
    store.delete(&id).map_err(|e| e.to_string())?;
    Ok(store.list())
}

/// The plan as a PDF to scale on A4. `date` is the phone's local date, for the title block.
#[tauri::command]
fn export_pdf(state: State<App>, id: String, date: String) -> Res<String> {
    let p = state.get(&id)?;
    let r = pdf::render(&p, &date.chars().take(24).collect::<String>());
    let path = state.export_dir()?.join(format!("{}.pdf", file_stem(&p.name)));
    std::fs::write(&path, r.bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn export_csv(state: State<App>, id: String) -> Res<String> {
    let p = state.get(&id)?;
    let path = state.export_dir()?.join(format!("{}-rooms.csv", file_stem(&p.name)));
    std::fs::write(&path, room_list_csv(&p)).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// A PNG drawn by the screens (the plan or the 3D view), saved for the share sheet.
#[tauri::command]
fn save_image(state: State<App>, request: Request<'_>) -> Res<String> {
    use base64::Engine;
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b.clone(),
        InvokeBody::Json(v) => base64::engine::general_purpose::STANDARD
            .decode(v.get("base64").and_then(|s| s.as_str()).ok_or("expected bytes")?)
            .map_err(|e| e.to_string())?,
    };
    if !bytes.starts_with(&[0x89, b'P', b'N', b'G']) || bytes.len() > 40_000_000 {
        return Err("not a picture".into());
    }
    // the screens send the name percent-encoded (headers carry only ASCII)
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).map(percent_decode).unwrap_or_else(|| "plan".into());
    let path = state.export_dir()?.join(format!("{}.png", file_stem(&name)));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_mobilekit::init())
        .setup(|app| {
            let p = app.path();
            let data = p.app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("roomwright"));
            let cache = p.app_cache_dir().unwrap_or_else(|_| data.join("cache"));
            let _ = std::fs::create_dir_all(&cache);
            app.manage(App { store: Mutex::new(Store::new(data.join("projects"))), cache });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            create_project,
            open_project,
            save_project,
            duplicate_project,
            delete_project,
            export_pdf,
            export_csv,
            save_image,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Roomwright");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stems() {
        assert_eq!(file_stem("Flat 4B / ground floor"), "Flat-4B-ground-floor");
        assert_eq!(file_stem("///"), "plan");
        assert!(safe_id(&new_id()));
    }
}
