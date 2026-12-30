use std::process::{Command, Stdio};

const FIELDS: &str = "number,title,url,repository,updatedAt";

const ACTIVITY: &str = "query($from:GitTimestamp!,$to:GitTimestamp!,$prs:String!,$issues:String!){viewer{repositories(first:20,ownerAffiliations:OWNER,orderBy:{field:PUSHED_AT,direction:DESC}){nodes{nameWithOwner defaultBranchRef{target{...on Commit{history(first:15,since:$from,until:$to){totalCount nodes{messageHeadline}}}}}releases(first:30,orderBy:{field:CREATED_AT,direction:DESC}){nodes{tagName url publishedAt isDraft}}}}}prs:search(type:ISSUE,first:50,query:$prs){nodes{...on PullRequest{number title url mergedAt repository{nameWithOwner}}}}issues:search(type:ISSUE,first:50,query:$issues){nodes{...on Issue{number title url closedAt repository{nameWithOwner}}}}}";

fn search(kind: &str, filter: &str) -> Result<serde_json::Value, String> {
  gh(&["search", kind, filter, "--state=open", "--limit=30", "--json", FIELDS])
}

fn gh(args: &[&str]) -> Result<serde_json::Value, String> {
  let env = crate::terminal::fresh_env();
  let bin = crate::harness::which(&env, "gh").ok_or("GitHub CLI (gh) was not found on PATH")?;
  let mut command = Command::new(bin);
  command
    .args(args)
    .env_clear()
    .envs(env.iter().map(|(k, v)| (k, v)))
    .env("GH_PROMPT_DISABLED", "1")
    .env("NO_COLOR", "1")
    .stdin(Stdio::null());
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000);
  }
  let out = command.output().map_err(|e| format!("Could not run gh: {e}"))?;
  if !out.status.success() {
    return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
  }
  serde_json::from_slice(&out.stdout).map_err(|e| format!("gh returned unreadable output: {e}"))
}

#[tauri::command]
pub async fn github_inbox() -> Result<serde_json::Value, String> {
  tauri::async_runtime::spawn_blocking(|| {
    Ok(serde_json::json!({
      "reviews": search("prs", "--review-requested=@me")?,
      "issues": search("issues", "--assignee=@me")?,
    }))
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn github_repos() -> Result<serde_json::Value, String> {
  tauri::async_runtime::spawn_blocking(|| gh(&["repo", "list", "--limit=1000", "--json", "nameWithOwner"])).await.map_err(|e| e.to_string())?
}

fn is_instant(s: &str) -> bool {
  s.len() == 20 && s.bytes().enumerate().all(|(i, b)| match i {
    4 | 7 => b == b'-',
    10 => b == b'T',
    13 | 16 => b == b':',
    19 => b == b'Z',
    _ => b.is_ascii_digit(),
  })
}

#[tauri::command]
pub async fn github_activity(from: String, to: String) -> Result<serde_json::Value, String> {
  if !is_instant(&from) || !is_instant(&to) {
    return Err("The dates must look like 2026-12-26T05:00:00Z".into());
  }
  tauri::async_runtime::spawn_blocking(move || {
    let args = [
      format!("query={ACTIVITY}"),
      format!("from={from}"),
      format!("to={to}"),
      format!("prs=author:@me is:pr is:merged merged:{from}..{to}"),
      format!("issues=is:issue is:closed user:@me closed:{from}..{to}"),
    ];
    let mut call = vec!["api", "graphql"];
    for arg in &args {
      call.extend(["-f", arg]);
    }
    gh(&call)
  })
  .await
  .map_err(|e| e.to_string())?
}

fn is_repo(repo: &str) -> bool {
  let ok = |s: &str| !s.is_empty() && s.len() <= 100 && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'));
  repo.split_once('/').is_some_and(|(owner, name)| ok(owner) && ok(name))
}

#[tauri::command]
pub async fn github_stars(repos: Vec<String>) -> Result<serde_json::Value, String> {
  if repos.is_empty() || repos.len() > 20 || !repos.iter().all(|r| is_repo(r)) {
    return Err("A repository must look like owner/name".into());
  }
  tauri::async_runtime::spawn_blocking(move || {
    let parts: Vec<String> = repos
      .iter()
      .enumerate()
      .map(|(i, repo)| {
        let (owner, name) = repo.split_once('/').unwrap_or_default();
        format!("r{i}:repository(owner:\"{owner}\",name:\"{name}\"){{nameWithOwner stargazers(last:100,orderBy:{{field:STARRED_AT,direction:ASC}}){{totalCount edges{{starredAt}}}}}}")
      })
      .collect();
    gh(&["api", "graphql", "-f", &format!("query={{{}}}", parts.join(" "))])
  })
  .await
  .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  #[test]
  fn only_plain_repository_names_reach_gh() {
    assert!(super::is_repo("joezhuo2/LLM-Inference-Engine") && super::is_repo("a/b.c_d"));
    for bad in ["halo", "a/b/c", "a/", "a/b\"){x}", "a/b c", ""] {
      assert!(!super::is_repo(bad), "{bad}");
    }
  }

  #[test]
  fn only_plain_utc_instants_reach_gh() {
    assert!(super::is_instant("2026-12-26T05:00:00Z"));
    for bad in ["2026-12-26", "2026-12-26T05:00:00.000Z", "2026-12-26T05:00:00Z user:x", "$(calc)-26T05:00:00Z"] {
      assert!(!super::is_instant(bad), "{bad}");
    }
  }
}
