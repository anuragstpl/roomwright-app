// Writes the starter flat as a PDF (for looking at the output): cargo run --example sample_pdf
use roomwright_core::{pdf, starter, Project};
fn main() {
    let p = Project { name: "Flat 4B".into(), plan: starter("flat"), ..Default::default() };
    let r = pdf::render(&p, "25 Dec 2026");
    std::fs::write("/tmp/flat.pdf", r.bytes).unwrap();
    println!("scale 1:{}", r.scale);
}
