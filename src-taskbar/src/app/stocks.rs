use super::*;

impl App {
  pub(super) fn stock_pin(&mut self, s: String) {
    self.stocks.pinned_ticker = (self.stocks.pinned_ticker.as_ref() != Some(&s)).then_some(s);
    self.save_stocks();
  }

  pub(super) fn stock_add(&mut self) {
    let s = self.text(Field::Ticker).trim().to_uppercase();
    let good = !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || ".-^=".contains(c));
    if !good {
      return self.say('\u{E783}', "That is not a ticker", "Type a symbol like AAPL", Mood::Bad);
    }
    if !self.stocks.tickers.contains(&s) {
      self.stocks.tickers.push(s);
      self.save_stocks();
    }
    self.set_text(Field::Ticker, "");
    self.refresh_quotes(true);
  }

  pub(super) fn stock_remove(&mut self, s: String) {
    self.stocks.tickers.retain(|t| *t != s);
    if self.stocks.pinned_ticker.as_ref() == Some(&s) {
      self.stocks.pinned_ticker = None;
    }
    self.save_stocks();
  }

  pub(super) fn stock_range(&mut self, r: &'static str) {
    self.stocks.quote_range = Some(r.into());
    self.save_stocks();
    self.refresh_quotes(true);
  }

  pub fn quote(&self, symbol: &str) -> Option<&Quote> {
    self.quotes.get(&(symbol.to_string(), self.range().to_string()))
  }

  pub fn range(&self) -> &'static str {
    let r = self.stocks.quote_range.as_deref().unwrap_or("1d");
    RANGES.into_iter().find(|x| *x == r).unwrap_or("1d")
  }

  pub fn pinned_stock(&self) -> Option<&str> {
    self.stocks.pinned_ticker.as_deref().filter(|p| self.stocks.tickers.iter().any(|t| t == p))
  }

  pub fn gain(&self, v: f64, currency: &str) -> String {
    if v > 0.0 && !self.cfg.private { format!("+{}", self.money(v, currency)) } else { self.money(v, currency) }
  }

  pub fn money(&self, v: f64, currency: &str) -> String {
    if self.cfg.private {
      return "•••".into();
    }
    let sign = if v < 0.0 { "-" } else { "" };
    let mark = match currency {
      "" | "USD" | "CAD" => "$",
      "EUR" => "€",
      "GBP" => "£",
      _ => "",
    };
    format!("{sign}{mark}{:.2}", v.abs())
  }

  pub fn refresh_quotes(&mut self, all: bool) {
    let range = self.range().to_string();
    let list: Vec<String> = if all { self.stocks.tickers.clone() } else { self.pinned_stock().map(String::from).into_iter().collect() };
    for s in list {
      let fresh = self.quotes.get(&(s.clone(), range.clone())).is_some_and(|q| self.now - q.at < 60);
      let waiting = self.calls.values().any(|c| *c == Asked::Quote(s.clone(), range.clone()));
      if !fresh && !waiting && self.luna_up {
        self.call("quote", json!({ "symbol": s, "range": range }), Asked::Quote(s.clone(), range.clone()));
      }
    }
  }

  fn save_stocks(&mut self) {
    let s = json!({ "tickers": self.stocks.tickers, "pinnedTicker": self.stocks.pinned_ticker, "quoteRange": self.stocks.quote_range });
    self.remember("stocks", s.clone());
    self.call("set_stocks", json!({ "stocks": s }), Asked::Tell("Stocks were not saved".into()));
  }
}
