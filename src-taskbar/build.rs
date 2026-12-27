fn main() {
  println!("cargo:rerun-if-changed=res");
  for app in ["luna-bar", "luna-files", "luna-terminal"] {
    embed_resource::compile_for(format!("res/{app}.rc"), [app], embed_resource::NONE).manifest_required().unwrap();
  }
}
