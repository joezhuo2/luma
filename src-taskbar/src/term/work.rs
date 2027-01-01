use super::suggest::Item;

pub enum Msg {
  Out(u64),
  Left(u64, u32),
  Bell(u64),
  Copy(u64, String),
  Found(u64, String, Vec<Item>),
  Shells(Vec<super::shells::Shell>),
}

pub type Post = crate::window::Post<Msg>;
