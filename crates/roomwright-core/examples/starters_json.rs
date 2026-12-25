// Prints the starter layouts as JSON for the screens' thumbnails and browser stand-in:
//   cargo run --example starters_json > ../../src/starters.json
use roomwright_core::starter;
fn main() {
    let m: std::collections::BTreeMap<&str, _> = ["blank", "room", "studio", "flat"].iter().map(|k| (*k, starter(k))).collect();
    println!("{}", serde_json::to_string(&m).unwrap());
}
