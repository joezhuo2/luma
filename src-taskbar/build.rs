use std::path::Path;

fn version(manifest: &str) -> &str {
  manifest.lines().find_map(|l| l.trim().strip_prefix("\"version\": \"")?.split('"').next()).expect("package.json has a version")
}

fn main() {
  println!("cargo:rerun-if-changed=res");
  println!("cargo:rerun-if-changed=../package.json");
  let manifest = std::fs::read_to_string("../package.json").unwrap();
  let version = version(&manifest);
  let numbers = version.split('-').next().unwrap().replace('.', ",");
  let here = std::env::var("CARGO_MANIFEST_DIR").unwrap().replace('\\', "/");
  let out = std::env::var("OUT_DIR").unwrap();
  for (app, name, icon) in [("luna-bar", "Luna Taskbar", "../src-tauri/icons/icon.ico"), ("luna-files", "Luna Files", "res/luna-files.ico"), ("luna-terminal", "Luna Terminal", "res/luna-terminal.ico")] {
    let rc = Path::new(&out).join(format!("{app}.rc"));
    let text = format!(
      r#"1 24 "{here}/res/{app}.manifest"
1 ICON "{here}/{icon}"
1 VERSIONINFO
FILEVERSION {numbers},0
PRODUCTVERSION {numbers},0
FILEOS 0x40004
FILETYPE 0x1
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "CompanyName", "Luna"
      VALUE "FileDescription", "{name}"
      VALUE "FileVersion", "{version}"
      VALUE "InternalName", "{app}"
      VALUE "OriginalFilename", "{app}.exe"
      VALUE "ProductName", "Luna"
      VALUE "ProductVersion", "{version}"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x0409, 1200
  END
END
"#
    );
    std::fs::write(&rc, text).unwrap();
    embed_resource::compile_for(&rc, [app], embed_resource::NONE).manifest_required().unwrap();
  }
}
