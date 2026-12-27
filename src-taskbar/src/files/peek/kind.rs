#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
  Picture,
  Moving,
  Media,
  Pages,
  Text(Lang),
  Unknown,
  Other,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Lang {
  #[default]
  None,
  C,
  Rust,
  Hash,
  Dash,
  Tags,
  Config,
}

const C_WORDS: &[&str] = &[
  "abstract", "as", "async", "auto", "await", "base", "bool", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "constexpr", "continue", "default", "defer", "delete", "do", "double", "else", "enum", "export", "extends", "extern", "false", "final", "finally", "float", "for", "foreach", "from", "func", "function", "get", "go", "goto", "if", "implements", "import", "in", "inline", "instanceof", "int", "interface", "internal", "is", "let", "long", "namespace", "new", "null", "nullptr", "operator", "out", "override", "package", "private", "protected", "public", "readonly", "ref", "return", "sealed", "set", "short", "signed", "sizeof", "static", "string", "struct", "super", "switch", "template", "this", "throw", "throws", "true", "try", "type", "typedef", "typename", "typeof", "undefined", "union", "unsigned", "using", "var", "virtual", "void", "volatile", "while", "yield",
];
const RUST_WORDS: &[&str] = &[
  "Err", "None", "Ok", "Self", "Some", "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern", "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return", "self", "static", "struct", "super", "trait", "true", "type", "unsafe", "use", "where", "while",
];
const HASH_WORDS: &[&str] = &[
  "False", "Function", "None", "Param", "True", "and", "as", "async", "await", "begin", "break", "case", "class", "continue", "def", "del", "do", "done", "echo", "elif", "else", "elseif", "end", "esac", "except", "export", "false", "fi", "finally", "for", "foreach", "from", "function", "global", "if", "import", "in", "is", "lambda", "local", "module", "nil", "nonlocal", "not", "null", "or", "param", "pass", "raise", "require", "return", "self", "set", "then", "true", "try", "unless", "until", "while", "with", "yield",
];
const DASH_WORDS: &[&str] = &[
  "ALTER", "AND", "AS", "BY", "CREATE", "DELETE", "DROP", "FROM", "GROUP", "HAVING", "IN", "INDEX", "INNER", "INSERT", "INTO", "IS", "JOIN", "KEY", "LEFT", "LIMIT", "NOT", "NULL", "ON", "OR", "ORDER", "OUTER", "PRIMARY", "RIGHT", "SELECT", "SET", "TABLE", "UNION", "UPDATE", "VALUES", "VIEW", "WHERE", "and", "as", "by", "create", "delete", "do", "else", "elseif", "end", "false", "for", "from", "function", "group", "if", "in", "insert", "into", "is", "join", "left", "limit", "local", "nil", "not", "null", "on", "or", "order", "repeat", "return", "select", "set", "table", "then", "true", "until", "update", "values", "where", "while",
];

type Marks = (&'static [&'static str], Option<(&'static str, &'static str)>, &'static str, &'static [&'static str]);

impl Lang {
  pub fn marks(self) -> Marks {
    match self {
      Lang::None => (&[], None, "", &[]),
      Lang::C => (&["//"], Some(("/*", "*/")), "\"'`", C_WORDS),
      Lang::Rust => (&["//"], Some(("/*", "*/")), "\"'", RUST_WORDS),
      Lang::Hash => (&["#"], None, "\"'", HASH_WORDS),
      Lang::Dash => (&["--"], Some(("/*", "*/")), "\"'", DASH_WORDS),
      Lang::Tags => (&[], Some(("<!--", "-->")), "\"", &[]),
      Lang::Config => (&["#", ";"], None, "\"", &["false", "no", "null", "off", "on", "true", "yes"]),
    }
  }
}

pub fn of(ext: &str) -> Kind {
  match ext {
    "png" | "jpg" | "jpeg" | "jpe" | "jfif" | "bmp" | "dib" | "ico" | "tif" | "tiff" | "webp" | "heic" | "heif" | "hif" | "avif" | "jxl" | "jxr" | "wdp" | "hdp" | "dng" | "cr2" | "cr3" | "nef" | "arw" | "raf" | "orf" | "rw2" => Kind::Picture,
    "gif" => Kind::Moving,
    "mp4" | "m4v" | "mov" | "mkv" | "webm" | "avi" | "wmv" | "asf" | "3gp" | "3g2" | "mpg" | "mpeg" | "mts" | "m2ts" | "mp3" | "m4a" | "m4b" | "aac" | "adts" | "wav" | "flac" | "ogg" | "oga" | "opus" | "wma" | "ac3" | "amr" => Kind::Media,
    "pdf" => Kind::Pages,
    "txt" | "md" | "markdown" | "log" | "csv" | "tsv" | "srt" | "vtt" | "tex" | "nfo" => Kind::Text(Lang::None),
    "c" | "h" | "cc" | "cpp" | "cxx" | "hpp" | "hxx" | "cs" | "java" | "js" | "jsx" | "mjs" | "cjs" | "tsx" | "go" | "swift" | "kt" | "kts" | "php" | "dart" | "scala" | "css" | "scss" | "less" | "json" | "jsonc" | "json5" | "hlsl" | "glsl" | "wgsl" | "cu" | "cuh" | "shader" | "proto" | "zig" => Kind::Text(Lang::C),
    "rs" => Kind::Text(Lang::Rust),
    "py" | "pyw" | "rb" | "sh" | "bash" | "zsh" | "ps1" | "psm1" | "psd1" | "r" | "pl" | "cmake" | "mk" | "dockerfile" => Kind::Text(Lang::Hash),
    "sql" | "lua" | "hs" => Kind::Text(Lang::Dash),
    "html" | "htm" | "xml" | "xaml" | "svg" | "vue" | "svelte" | "csproj" | "vcxproj" | "props" | "plist" => Kind::Text(Lang::Tags),
    "yml" | "yaml" | "toml" | "ini" | "cfg" | "conf" | "env" | "lock" | "properties" | "editorconfig" | "gitignore" | "gitattributes" | "gitconfig" | "inf" | "reg" => Kind::Text(Lang::Config),
    "rtf" | "exe" | "dll" | "sys" | "msi" | "zip" | "7z" | "rar" | "gz" | "tar" | "iso" | "img" | "vhd" | "vhdx" | "lnk" | "url" | "docx" | "xlsx" | "pptx" | "doc" | "xls" | "ppt" | "db" | "pdb" | "lib" | "obj" | "class" | "jar" | "apk" => Kind::Other,
    _ => Kind::Unknown,
  }
}

pub fn packets(b: &[u8]) -> bool {
  b.len() > 376 && [0, 188, 376].iter().all(|i| b[*i] == 0x47)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn words_are_sorted_so_they_can_be_found() {
    for l in [C_WORDS, RUST_WORDS, HASH_WORDS, DASH_WORDS, Lang::Config.marks().3] {
      assert!(l.windows(2).all(|w| w[0] < w[1]), "{:?}", l.windows(2).find(|w| w[0] >= w[1]));
    }
  }

  #[test]
  fn ts_is_code_unless_it_is_a_recording() {
    assert_eq!(of("ts"), Kind::Unknown);
    let mut b = vec![0u8; 400];
    [0, 188, 376].iter().for_each(|i| b[*i] = 0x47);
    assert!(packets(&b) && !packets(b"GGG"));
  }
}
