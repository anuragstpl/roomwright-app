//! The plan as a one-page PDF, drawn to a standard scale (1:50, 1:100 …) on A4, with room
//! names and areas, edge lengths, doors, windows, furniture, a scale bar and a title block.
//! A small hand-written PDF (vector lines and the built-in Helvetica), no dependencies.

use crate::plan::{centroid, clockwise, OpeningKind, Pt};
use crate::project::{fmt_area, fmt_len, Project};
use std::fmt::Write;

const PT_PER_CM: f64 = 28.346_456_7;
const SCALES: [f64; 10] = [20.0, 25.0, 50.0, 75.0, 100.0, 150.0, 200.0, 250.0, 500.0, 1000.0];

fn floor_tint(f: &str) -> (f64, f64, f64) {
    match f {
        "oak" => (0.953, 0.906, 0.827),
        "walnut" => (0.894, 0.827, 0.765),
        "tile" => (0.925, 0.933, 0.937),
        "marble" => (0.945, 0.941, 0.925),
        "carpet" => (0.925, 0.902, 0.945),
        "concrete" => (0.902, 0.902, 0.89),
        _ => (0.97, 0.97, 0.97),
    }
}

/// Text in the PDF's WinAnsi encoding (unknown characters become '?').
fn pdf_text(s: &str) -> Vec<u8> {
    let mut out = Vec::new();
    for c in s.chars() {
        let b: u8 = match c {
            '(' | ')' | '\\' => {
                out.push(b'\\');
                c as u8
            }
            ' '..='~' => c as u8,
            '²' => 0xB2,
            '·' => 0xB7,
            '–' => 0x96,
            '—' => 0x97,
            '×' => 0xD7,
            '′' | '’' => b'\'',
            '″' | '“' | '”' => b'"',
            'é' => 0xE9,
            'è' => 0xE8,
            'à' => 0xE0,
            'ü' => 0xFC,
            'ö' => 0xF6,
            'ä' => 0xE4,
            'ñ' => 0xF1,
            _ => b'?',
        };
        out.push(b);
    }
    out
}

struct Page {
    ops: Vec<u8>,
    w: f64,
    h: f64,
}

impl Page {
    fn op(&mut self, s: &str) {
        self.ops.extend_from_slice(s.as_bytes());
        self.ops.push(b'\n');
    }
    fn stroke_rgb(&mut self, (r, g, b): (f64, f64, f64)) {
        self.op(&format!("{r:.3} {g:.3} {b:.3} RG"));
    }
    fn fill_rgb(&mut self, (r, g, b): (f64, f64, f64)) {
        self.op(&format!("{r:.3} {g:.3} {b:.3} rg"));
    }
    fn width(&mut self, w: f64) {
        self.op(&format!("{w:.2} w"));
    }
    fn poly(&mut self, pts: &[(f64, f64)], close: bool, paint: &str) {
        let mut s = String::new();
        for (i, (x, y)) in pts.iter().enumerate() {
            let _ = write!(s, "{x:.2} {y:.2} {} ", if i == 0 { "m" } else { "l" });
        }
        if close {
            s.push_str("h ");
        }
        s.push_str(paint);
        self.op(&s);
    }
    /// Text at (x, y), rotated by `angle` degrees, anchored: 0 left, 0.5 centre, 1 right.
    fn text(&mut self, x: f64, y: f64, size: f64, bold: bool, angle: f64, anchor: f64, s: &str) {
        let width = s.chars().count() as f64 * size * if bold { 0.56 } else { 0.52 };
        let (sn, cs) = angle.to_radians().sin_cos();
        let (tx, ty) = (x - cs * width * anchor, y - sn * width * anchor);
        self.ops.extend_from_slice(
            format!("BT /{} {size:.1} Tf {cs:.4} {sn:.4} {:.4} {cs:.4} {tx:.2} {ty:.2} Tm (", if bold { "F2" } else { "F1" }, -sn).as_bytes(),
        );
        self.ops.extend_from_slice(&pdf_text(s));
        self.ops.extend_from_slice(b") Tj ET\n");
    }
}

/// Quarter-circle-ish arc from `a` to `b` around `c` as one cubic Bézier.
fn arc_bezier(c: (f64, f64), a: (f64, f64), b: (f64, f64)) -> String {
    let k = 0.5523;
    let (c1, c2) = ((a.0 + (b.0 - c.0) * k, a.1 + (b.1 - c.1) * k), (b.0 + (a.0 - c.0) * k, b.1 + (a.1 - c.1) * k));
    format!("{:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c S", a.0, a.1, c1.0, c1.1, c2.0, c2.1, b.0, b.1)
}

pub struct Rendered {
    pub bytes: Vec<u8>,
    pub scale: f64,
}

pub fn render(p: &Project, date: &str) -> Rendered {
    let plan = &p.plan;
    let bounds = plan.bounds();
    let (bw, bh) = bounds.map(|b| (b.w().max(100.0), b.h().max(100.0))).unwrap_or((400.0, 300.0));
    let landscape = bw > bh;
    let (pw, ph) = if landscape { (841.89, 595.28) } else { (595.28, 841.89) };
    let (margin, title_h) = (36.0, 58.0);
    let pad = plan.wall + 10.0; // room around the plan for the outer walls (cm); edge labels sit inside
    let (aw, ah) = (pw - 2.0 * margin, ph - 2.0 * margin - title_h);
    let scale = SCALES.iter().copied().find(|n| (bw + 2.0 * pad) * PT_PER_CM / n <= aw && (bh + 2.0 * pad) * PT_PER_CM / n <= ah).unwrap_or(1000.0);
    let k = PT_PER_CM / scale;
    let origin = bounds.map(|b| b.min).unwrap_or_default();
    let ox = margin + (aw - bw * k) / 2.0;
    // PDF y runs up: the plan's top edge sits at `top`, centred in the area above the title
    let top = ph - margin - (ah - bh * k) / 2.0;
    let tx = move |q: Pt| (ox + (q.x - origin.x) * k, top - (q.y - origin.y) * k);
    let mut pg = Page { ops: Vec::new(), w: pw, h: ph };
    pg.op("1 J 1 j");

    // floors
    for r in &plan.rooms {
        pg.fill_rgb(floor_tint(&r.floor));
        let pts: Vec<_> = r.pts.iter().map(|&q| tx(q)).collect();
        pg.poly(&pts, true, "f");
    }
    // edge lengths (under the furniture, so pieces stay readable)
    for r in &plan.rooms {
        let cw = clockwise(&r.pts);
        for i in 0..r.pts.len() {
            let (a, b) = (r.pts[i], r.pts[(i + 1) % r.pts.len()]);
            let len = a.dist(b);
            if len * k < 40.0 {
                continue;
            }
            let u = Pt::new((b.x - a.x) / len, (b.y - a.y) / len);
            let inward = if cw { Pt::new(-u.y, u.x) } else { Pt::new(u.y, -u.x) };
            let inset = plan.wall / 2.0 + 9.0 / k;
            let mid = Pt::new((a.x + b.x) / 2.0 + inward.x * inset, (a.y + b.y) / 2.0 + inward.y * inset);
            let (mx, my) = tx(mid);
            let mut ang = (-(u.y).atan2(u.x)).to_degrees();
            if ang > 90.0 {
                ang -= 180.0;
            } else if ang < -90.0 {
                ang += 180.0;
            }
            pg.text(mx, my - 2.5, 6.5, false, ang, 0.5, &fmt_len(len, p.unit));
        }
    }
    // furniture
    pg.stroke_rgb((0.42, 0.45, 0.5));
    pg.width(0.6);
    for it in &plan.items {
        let c: Vec<_> = it.corners().iter().map(|&q| tx(q)).collect();
        pg.fill_rgb(if it.kind == "rug" { (0.96, 0.96, 0.96) } else { (1.0, 1.0, 1.0) });
        pg.poly(&c, true, "B");
        // a horizontal label, when it fits inside the piece as drawn
        let xs: Vec<f64> = c.iter().map(|q| q.0).collect();
        let ys: Vec<f64> = c.iter().map(|q| q.1).collect();
        let (bw_pt, bh_pt) = (
            xs.iter().cloned().fold(f64::MIN, f64::max) - xs.iter().cloned().fold(f64::MAX, f64::min),
            ys.iter().cloned().fold(f64::MIN, f64::max) - ys.iter().cloned().fold(f64::MAX, f64::min),
        );
        let name = if it.label.is_empty() { it.kind.replace('_', " ") } else { it.label.clone() };
        if name.chars().count() as f64 * 5.5 * 0.52 <= bw_pt - 4.0 && bh_pt >= 9.0 {
            let (cx, cy) = tx(Pt::new(it.x, it.y));
            pg.fill_rgb((0.42, 0.45, 0.5));
            pg.text(cx, cy - 2.0, 5.5, false, 0.0, 0.5, &name);
        }
    }
    // walls
    pg.stroke_rgb((0.114, 0.141, 0.2));
    pg.width((plan.wall * k).max(1.2));
    pg.op("2 J");
    for r in &plan.rooms {
        let pts: Vec<_> = r.pts.iter().map(|&q| tx(q)).collect();
        pg.poly(&pts, true, "S");
    }
    pg.op("1 J");
    // doors and windows
    for o in &plan.openings {
        let Some(r) = plan.room(&o.room) else { continue };
        let (a, b) = (r.pts[o.edge], r.pts[(o.edge + 1) % r.pts.len()]);
        let len = a.dist(b).max(1e-6);
        let u = Pt::new((b.x - a.x) / len, (b.y - a.y) / len);
        let inward = if clockwise(&r.pts) { Pt::new(-u.y, u.x) } else { Pt::new(u.y, -u.x) };
        let s = Pt::new(a.x + u.x * (o.at - o.width / 2.0), a.y + u.y * (o.at - o.width / 2.0));
        let e = Pt::new(a.x + u.x * (o.at + o.width / 2.0), a.y + u.y * (o.at + o.width / 2.0));
        pg.stroke_rgb((1.0, 1.0, 1.0));
        pg.width((plan.wall * k).max(1.2) + 1.0);
        pg.op("0 J");
        pg.poly(&[tx(s), tx(e)], false, "S");
        pg.op("1 J");
        match o.kind {
            OpeningKind::Door => {
                let (hinge, other) = if o.flip { (e, s) } else { (s, e) };
                let n = if o.out { Pt::new(-inward.x, -inward.y) } else { inward };
                let leaf = Pt::new(hinge.x + n.x * o.width, hinge.y + n.y * o.width);
                pg.stroke_rgb((0.114, 0.141, 0.2));
                pg.width(0.8);
                pg.poly(&[tx(hinge), tx(leaf)], false, "S");
                pg.width(0.5);
                pg.op(&arc_bezier(tx(hinge), tx(leaf), tx(other)));
            }
            OpeningKind::Window => {
                let off = plan.wall / 2.0 * 0.6;
                pg.stroke_rgb((0.114, 0.141, 0.2));
                pg.width(0.5);
                for side in [-1.0, 1.0] {
                    let d = Pt::new(inward.x * off * side, inward.y * off * side);
                    pg.poly(&[tx(Pt::new(s.x + d.x, s.y + d.y)), tx(Pt::new(e.x + d.x, e.y + d.y))], false, "S");
                }
                pg.poly(&[tx(s), tx(e)], false, "S");
            }
            OpeningKind::Gap => {}
        }
    }
    // room names and areas
    for r in &plan.rooms {
        let (cx, cy) = tx(centroid(&r.pts));
        pg.fill_rgb((0.114, 0.141, 0.2));
        pg.text(cx, cy + 2.0, 9.0, true, 0.0, 0.5, if r.name.is_empty() { "Room" } else { &r.name });
        pg.fill_rgb((0.37, 0.4, 0.46));
        pg.text(cx, cy - 9.0, 7.5, false, 0.0, 0.5, &fmt_area(crate::plan::area(&r.pts), p.unit));
    }
    // title block
    let base = margin;
    pg.stroke_rgb((0.114, 0.141, 0.2));
    pg.width(0.8);
    pg.poly(&[(margin, base + title_h - 10.0), (pw - margin, base + title_h - 10.0)], false, "S");
    pg.fill_rgb((0.114, 0.141, 0.2));
    pg.text(margin, base + 22.0, 13.0, true, 0.0, 0.0, &p.name);
    pg.fill_rgb((0.37, 0.4, 0.46));
    let info = format!("Floor area {} · Scale 1:{} on A4 · {}", fmt_area(plan.total_area(), p.unit), scale as i64, date);
    pg.text(margin, base + 8.0, 8.0, false, 0.0, 0.0, &info);
    // scale bar: 0, 1 m … up to 5 m (or feet)
    let step_cm = match p.unit {
        crate::plan::Unit::Metric => 100.0,
        crate::plan::Unit::Imperial => 30.48 * 3.0,
    };
    let steps = [1.0, 2.0, 5.0].iter().copied().rev().find(|n| n * step_cm * k <= 160.0).unwrap_or(1.0) as usize;
    let bar_x = pw - margin - steps as f64 * step_cm * k;
    for i in 0..steps {
        let x0 = bar_x + i as f64 * step_cm * k;
        pg.fill_rgb(if i % 2 == 0 { (0.114, 0.141, 0.2) } else { (1.0, 1.0, 1.0) });
        pg.op(&format!("{x0:.2} {:.2} {:.2} 4 re B", base + 20.0, step_cm * k));
    }
    pg.fill_rgb((0.37, 0.4, 0.46));
    pg.text(bar_x, base + 8.0, 7.0, false, 0.0, 0.0, "0");
    let end = match p.unit {
        crate::plan::Unit::Metric => format!("{steps} m"),
        crate::plan::Unit::Imperial => format!("{} ft", steps * 3),
    };
    pg.text(pw - margin, base + 8.0, 7.0, false, 0.0, 1.0, &end);
    pg.text(pw - margin, base + 30.0, 7.0, false, 0.0, 1.0, "Roomwright");

    Rendered { bytes: assemble(&pg), scale }
}

fn assemble(pg: &Page) -> Vec<u8> {
    let mut out: Vec<u8> = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets = Vec::new();
    let mut obj = |out: &mut Vec<u8>, body: &[u8]| {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n", offsets.len()).as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    };
    obj(&mut out, b"<< /Type /Catalog /Pages 2 0 R >>");
    obj(&mut out, b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(
        &mut out,
        format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {:.2} {:.2}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>", pg.w, pg.h).as_bytes(),
    );
    obj(&mut out, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(&mut out, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    let mut stream = format!("<< /Length {} >>\nstream\n", pg.ops.len()).into_bytes();
    stream.extend_from_slice(&pg.ops);
    stream.extend_from_slice(b"\nendstream");
    obj(&mut out, &stream);
    let xref = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", offsets.len() + 1).as_bytes());
    for o in &offsets {
        out.extend_from_slice(format!("{o:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", offsets.len() + 1).as_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::starter;

    #[test]
    fn flat_fits_at_1_to_50_on_a4() {
        let p = Project { name: "Flat 4B".into(), plan: starter("flat"), ..Default::default() };
        let r = render(&p, "25 Dec 2026");
        assert_eq!(r.scale, 50.0);
        let s = String::from_utf8_lossy(&r.bytes);
        assert!(s.starts_with("%PDF-1.4"));
        assert!(s.contains("(Flat 4B) Tj"));
        assert!(s.contains("Scale 1:50 on A4"));
        assert!(s.trim_end().ends_with("%%EOF"));
        // the xref offsets point at the objects
        let xref_at: usize = s.rsplit("startxref\n").next().unwrap().lines().next().unwrap().parse().unwrap();
        assert!(r.bytes[xref_at..].starts_with(b"xref"));
    }

    #[test]
    fn big_plans_get_a_smaller_scale_and_text_is_escaped() {
        let mut plan = starter("room");
        for r in &mut plan.rooms {
            for q in &mut r.pts {
                q.x *= 10.0;
                q.y *= 10.0;
            }
        }
        let p = Project { name: "Barn (big) \\ ²".into(), plan, ..Default::default() };
        let r = render(&p, "x");
        assert!(r.scale >= 250.0);
        let s = String::from_utf8_lossy(&r.bytes);
        assert!(s.contains("(Barn \\(big\\) \\\\ "));
    }
}
