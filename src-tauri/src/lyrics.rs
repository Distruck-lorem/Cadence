use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsCandidate {
    pub id: i64,
    pub track_name: String,
    pub artist_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced_lyrics: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plain_lyrics: Option<String>,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub word_synced: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NativeLyricsResponse {
    pub candidates: Vec<LyricsCandidate>,
}

pub fn format_lrc_tag(ms: f64) -> String {
    let safe_sec = (ms / 1000.0).max(0.0);
    let mins = (safe_sec / 60.0).floor() as u64;
    let secs = safe_sec - (mins as f64 * 60.0);
    format!("{:02}:{:05.2}", mins, secs)
}

fn stable_neg_id(key: &str) -> i64 {
    let mut hash: u32 = 2166136261;
    for b in key.as_bytes() {
        hash ^= *b as u32;
        hash = hash.wrapping_mul(16777619);
    }
    -((hash as i64).abs().max(1))
}

pub fn is_credit_line(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return false;
    }
    let prefixes = [
        "作词", "作詞", "作曲", "编曲", "編曲", "制作人", "製作人", "混音", "母带", "母帶",
        "录音", "錄音", "吉他", "贝斯", "貝斯", "和声", "和聲", "出品", "发行", "發行",
        "音频编辑", "音頻編輯", "监制", "監製", "策划", "策劃", "统筹", "統籌", "词：", "曲：",
        "词:", "曲:", "詞：", "詞:", "（未经著作权人", "(未经著作权人", "未经著作权人", "未經著作權人",
    ];
    if prefixes.iter().any(|p| trimmed.starts_with(p)) {
        return true;
    }
    let lower = trimmed.to_lowercase();
    let publisher_markers = [
        "有限公司",
        "co., ltd",
        "co.,ltd",
        "universal music",
        "sony music",
        "warner music",
        "不得翻录",
        "不得翻錄",
    ];
    trimmed.len() <= 160 && publisher_markers.iter().any(|m| lower.contains(m))
}

pub fn clean_lrc_text(raw: &str) -> Option<String> {
    let mut out: Vec<String> = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('{') {
            continue;
        }
        if let Some(bracket_end) = trimmed.find(']') {
            let content = trimmed[bracket_end + 1..].trim();
            // Strip enhanced word tags only to inspect credit prefix
            let plain_check = strip_angle_tags(content);
            if is_credit_line(&plain_check) {
                continue;
            }
            out.push(trimmed.to_string());
        }
    }
    if out.len() >= 2 {
        Some(out.join("\n"))
    } else {
        None
    }
}

fn strip_angle_tags(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut inside = false;
    for ch in input.chars() {
        if ch == '<' {
            inside = true;
        } else if ch == '>' {
            inside = false;
        } else if !inside {
            result.push(ch);
        }
    }
    result
}

pub fn convert_lyricsplus_to_enhanced(lyrics_arr: &[Value]) -> Option<(String, bool)> {
    let mut out: Vec<String> = Vec::new();
    let mut prev_end_ms: Option<f64> = None;
    let mut any_word_sync = false;

    for item in lyrics_arr {
        let start_ms = item.get("time").and_then(Value::as_f64)?;
        let dur_ms = item.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
        let text = item.get("text").and_then(Value::as_str).unwrap_or("").trim();
        if text.is_empty() || is_credit_line(text) {
            continue;
        }

        if let Some(prev) = prev_end_ms {
            if start_ms - prev >= 5000.0 {
                out.push(format!("[{}]", format_lrc_tag(prev)));
            }
        }

        if let Some(syllables) = item.get("syllabus").and_then(Value::as_array) {
            if !syllables.is_empty() {
                let mut line_str = format!("[{}]", format_lrc_tag(start_ms));
                let mut last_end = start_ms + dur_ms;
                let mut count = 0usize;
                for syl in syllables {
                    let s_time = syl.get("time").and_then(Value::as_f64).unwrap_or(start_ms);
                    let s_dur = syl.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
                    let s_text = syl.get("text").and_then(Value::as_str).unwrap_or("");
                    if s_text.is_empty() {
                        continue;
                    }
                    line_str.push_str(&format!("<{}>{}", format_lrc_tag(s_time), s_text));
                    last_end = last_end.max(s_time + s_dur);
                    count += 1;
                }
                if count > 0 {
                    any_word_sync = true;
                    line_str.push_str(&format!("<{}>", format_lrc_tag(last_end)));
                    out.push(line_str);
                    prev_end_ms = Some(last_end);
                    continue;
                }
            }
        }

        out.push(format!("[{}]{}", format_lrc_tag(start_ms), text));
        prev_end_ms = Some(if dur_ms > 0.0 {
            start_ms + dur_ms
        } else {
            start_ms + 3000.0
        });
    }

    if out.len() >= 2 {
        Some((out.join("\n"), any_word_sync))
    } else {
        None
    }
}

fn build_client() -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Cadence/0.1")
        .build()
}

async fn fetch_lyricsplus(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration: Option<f64>,
) -> Vec<LyricsCandidate> {
    if title.is_empty() {
        return vec![];
    }
    let mut params = vec![("title", title.to_string())];
    if !artist.is_empty() {
        params.push(("artist", artist.to_string()));
    }
    if let Some(d) = duration {
        if d > 0.0 {
            params.push(("duration", (d.round() as i64).to_string()));
        }
    }

    let Ok(res) = client
        .get("https://lyricsplus.binimum.org/v2/lyrics/get")
        .query(&params)
        .send()
        .await
    else {
        return vec![];
    };
    if !res.status().is_success() {
        return vec![];
    }
    let Ok(json) = res.json::<Value>().await else {
        return vec![];
    };
    let Some(arr) = json.get("lyrics").and_then(Value::as_array) else {
        return vec![];
    };
    let Some((lrc, word_synced)) = convert_lyricsplus_to_enhanced(arr) else {
        return vec![];
    };

    let meta = json.get("metadata");
    let src_name = meta
        .and_then(|m| m.get("source"))
        .and_then(Value::as_str)
        .unwrap_or("lyricsplus")
        .to_lowercase();

    vec![LyricsCandidate {
        id: stable_neg_id(&format!("lp:{}:{}:{}", src_name, title, artist)),
        track_name: title.to_string(),
        artist_name: if artist.is_empty() {
            "Lyrics+".to_string()
        } else {
            artist.to_string()
        },
        album_name: None,
        duration,
        synced_lyrics: Some(lrc),
        plain_lyrics: None,
        source: "lyricsplus".to_string(),
        word_synced: Some(word_synced),
    }]
}

async fn fetch_simpmusic(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    video_id: Option<&str>,
    duration: Option<f64>,
) -> Vec<LyricsCandidate> {
    let mut out = Vec::new();
    let urls: Vec<String> = if let Some(vid) = video_id.filter(|v| !v.is_empty()) {
        vec![format!("https://api-lyrics.simpmusic.org/v1/{}", vid)]
    } else if !title.is_empty() {
        let q = format!("{} {}", title, artist).trim().to_string();
        vec![format!(
            "https://api-lyrics.simpmusic.org/v1/search?q={}",
            urlencoding_basic(&q)
        )]
    } else {
        vec![]
    };

    for url in urls {
        let Ok(res) = client
            .get(&url)
            .header("User-Agent", "SimpMusicLyrics/1.0")
            .send()
            .await
        else {
            continue;
        };
        if !res.status().is_success() {
            continue;
        }
        let Ok(json) = res.json::<Value>().await else {
            continue;
        };
        let items = json
            .get("data")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        for item in items.into_iter().take(3) {
            let rich = item.get("richSyncLyrics").and_then(Value::as_str);
            let synced = item.get("syncedLyrics").and_then(Value::as_str);
            let plain = item.get("plainLyrics").and_then(Value::as_str);
            let picked_synced = rich
                .and_then(clean_lrc_text)
                .or_else(|| synced.and_then(clean_lrc_text));
            let is_word = rich.is_some() && picked_synced.as_deref().map(|s| s.contains('<')).unwrap_or(false);
            if picked_synced.is_none() && plain.is_none() {
                continue;
            }
            let item_title = item
                .get("songTitle")
                .or_else(|| item.get("title"))
                .and_then(Value::as_str)
                .unwrap_or(title)
                .to_string();
            let item_artist = item
                .get("artistName")
                .or_else(|| item.get("artist"))
                .and_then(Value::as_str)
                .unwrap_or(artist)
                .to_string();
            let item_dur = item
                .get("durationSeconds")
                .and_then(Value::as_f64)
                .or(duration);

            out.push(LyricsCandidate {
                id: stable_neg_id(&format!("sm:{}:{}:{}", item_title, item_artist, out.len())),
                track_name: item_title,
                artist_name: item_artist,
                album_name: item.get("albumName").and_then(Value::as_str).map(String::from),
                duration: item_dur,
                synced_lyrics: picked_synced,
                plain_lyrics: plain.map(String::from),
                source: "simpmusic".to_string(),
                word_synced: Some(is_word),
            });
        }
    }
    out
}

async fn search_netease_songs(client: &reqwest::Client, query: &str) -> Vec<Value> {
    let Ok(search_res) = client
        .get("https://music.163.com/api/cloudsearch/pc")
        .query(&[("s", query), ("type", "1"), ("limit", "5")])
        .header("Referer", "https://music.163.com/")
        .send()
        .await
    else {
        return vec![];
    };
    let Ok(search_json) = search_res.json::<Value>().await else {
        return vec![];
    };
    search_json
        .get("result")
        .and_then(|r| r.get("songs"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

async fn fetch_netease(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration: Option<f64>,
) -> Vec<LyricsCandidate> {
    if title.is_empty() {
        return vec![];
    }
    let query = format!("{} {}", title, artist).trim().to_string();
    let mut songs = search_netease_songs(client, &query).await;
    if songs.is_empty() && !artist.is_empty() {
        songs = search_netease_songs(client, title).await;
    }
    if songs.is_empty() {
        return vec![];
    }

    let mut out = Vec::new();
    for song in songs.iter().take(2) {
        let Some(song_id) = song.get("id").and_then(Value::as_i64) else {
            continue;
        };
        let s_name = song.get("name").and_then(Value::as_str).unwrap_or(title);
        let s_artist = song
            .get("ar")
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
            .and_then(|a| a.get("name"))
            .and_then(Value::as_str)
            .unwrap_or(artist);
        let s_dur = song
            .get("dt")
            .and_then(Value::as_f64)
            .map(|ms| ms / 1000.0)
            .or(duration);

        let Ok(lrc_res) = client
            .get("https://music.163.com/api/song/lyric")
            .query(&[
                ("id", song_id.to_string()),
                ("lv", "1".to_string()),
                ("tv", "-1".to_string()),
            ])
            .header("Referer", "https://music.163.com/")
            .send()
            .await
        else {
            continue;
        };
        let Ok(lrc_json) = lrc_res.json::<Value>().await else {
            continue;
        };
        let raw_lrc = lrc_json
            .get("lrc")
            .and_then(|l| l.get("lyric"))
            .and_then(Value::as_str);
        if let Some(cleaned) = raw_lrc.and_then(clean_lrc_text) {
            out.push(LyricsCandidate {
                id: stable_neg_id(&format!("ne:{}", song_id)),
                track_name: s_name.to_string(),
                artist_name: s_artist.to_string(),
                album_name: song
                    .get("al")
                    .and_then(|a| a.get("name"))
                    .and_then(Value::as_str)
                    .map(String::from),
                duration: s_dur,
                synced_lyrics: Some(cleaned),
                plain_lyrics: None,
                source: "netease".to_string(),
                word_synced: Some(false),
            });
        }
    }
    out
}

async fn search_qq_items(client: &reqwest::Client, query: &str) -> Vec<Value> {
    let Ok(search_res) = client
        .get("https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg")
        .query(&[("key", query), ("format", "json")])
        .header("Referer", "https://y.qq.com/")
        .send()
        .await
    else {
        return vec![];
    };
    let Ok(search_json) = search_res.json::<Value>().await else {
        return vec![];
    };
    search_json
        .get("data")
        .and_then(|d| d.get("song"))
        .and_then(|s| s.get("itemlist"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

async fn fetch_qqmusic(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration: Option<f64>,
) -> Vec<LyricsCandidate> {
    if title.is_empty() {
        return vec![];
    }
    let query = format!("{} {}", title, artist).trim().to_string();
    let mut items = search_qq_items(client, &query).await;
    if items.is_empty() && !artist.is_empty() {
        items = search_qq_items(client, title).await;
    }
    if items.is_empty() {
        return vec![];
    }

    let mut out = Vec::new();
    for item in items.iter().take(2) {
        let Some(mid) = item.get("mid").and_then(Value::as_str) else {
            continue;
        };
        let Ok(lrc_res) = client
            .get("https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg")
            .query(&[("songmid", mid), ("format", "json"), ("nobase64", "0")])
            .header("Referer", "https://y.qq.com/")
            .send()
            .await
        else {
            continue;
        };
        let Ok(lrc_json) = lrc_res.json::<Value>().await else {
            continue;
        };
        let Some(b64) = lrc_json.get("lyric").and_then(Value::as_str) else {
            continue;
        };
        let Ok(decoded_bytes) = base64::engine::general_purpose::STANDARD.decode(b64.trim()) else {
            continue;
        };
        let Ok(decoded_str) = String::from_utf8(decoded_bytes) else {
            continue;
        };
        if let Some(cleaned) = clean_lrc_text(&decoded_str) {
            out.push(LyricsCandidate {
                id: stable_neg_id(&format!("qq:{}", mid)),
                track_name: item
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or(title)
                    .to_string(),
                artist_name: item
                    .get("singer")
                    .and_then(Value::as_str)
                    .unwrap_or(artist)
                    .to_string(),
                album_name: None,
                duration,
                synced_lyrics: Some(cleaned),
                plain_lyrics: None,
                source: "qqmusic".to_string(),
                word_synced: Some(false),
            });
        }
    }
    out
}

async fn fetch_lrclib(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
) -> Vec<LyricsCandidate> {
    if title.is_empty() {
        return vec![];
    }
    let query = format!("{} {}", title, artist).trim().to_string();
    let Ok(res) = client
        .get("https://lrclib.net/api/search")
        .query(&[("q", query.as_str())])
        .send()
        .await
    else {
        return vec![];
    };
    let Ok(items) = res.json::<Vec<Value>>().await else {
        return vec![];
    };
    let mut out = Vec::new();
    for item in items.into_iter().take(4) {
        let synced = item
            .get("syncedLyrics")
            .and_then(Value::as_str)
            .map(String::from);
        let plain = item
            .get("plainLyrics")
            .and_then(Value::as_str)
            .map(String::from);
        if synced.is_none() && plain.is_none() {
            continue;
        }
        out.push(LyricsCandidate {
            id: item
                .get("id")
                .and_then(Value::as_i64)
                .unwrap_or_else(|| stable_neg_id(&format!("lrc:{}:{}", title, out.len()))),
            track_name: item
                .get("trackName")
                .and_then(Value::as_str)
                .unwrap_or(title)
                .to_string(),
            artist_name: item
                .get("artistName")
                .and_then(Value::as_str)
                .unwrap_or(artist)
                .to_string(),
            album_name: item
                .get("albumName")
                .and_then(Value::as_str)
                .map(String::from),
            duration: item.get("duration").and_then(Value::as_f64),
            synced_lyrics: synced,
            plain_lyrics: plain,
            source: "lrclib".to_string(),
            word_synced: Some(false),
        });
    }
    out
}

fn urlencoding_basic(input: &str) -> String {
    let mut out = String::new();
    for b in input.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

pub async fn fetch_all_candidates(
    title: String,
    artist: String,
    duration: Option<f64>,
    video_id: Option<String>,
) -> NativeLyricsResponse {
    let Ok(client) = build_client() else {
        return NativeLyricsResponse { candidates: vec![] };
    };
    let t = title.trim().to_string();
    let a = artist.trim().to_string();
    let vid = video_id.as_deref();

    let (lp, sm, ne, qq, lrc) = tokio::join!(
        fetch_lyricsplus(&client, &t, &a, duration),
        fetch_simpmusic(&client, &t, &a, vid, duration),
        fetch_netease(&client, &t, &a, duration),
        fetch_qqmusic(&client, &t, &a, duration),
        fetch_lrclib(&client, &t, &a),
    );

    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    for item in lp
        .into_iter()
        .chain(sm)
        .chain(ne)
        .chain(qq)
        .chain(lrc)
    {
        if seen.insert(item.id) {
            candidates.push(item);
        }
    }

    NativeLyricsResponse { candidates }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn formats_lrc_timestamps_and_filters_credits() {
        assert_eq!(format_lrc_tag(87250.0), "01:27.25");
        assert_eq!(format_lrc_tag(0.0), "00:00.00");
        assert!(is_credit_line("作词：林宥嘉"));
        assert!(!is_credit_line("就在原點"));

        let cleaned = clean_lrc_text("[00:01.00]作词：某人\n[00:10.00]第一句\n[00:14.00]第二句")
            .expect("should keep valid lyric lines");
        assert!(!cleaned.contains("作词"));
        assert!(cleaned.contains("[00:10.00]第一句"));
    }

    #[test]
    fn converts_lyricsplus_syllables_to_enhanced_lrc() {
        let arr = vec![
            json!({
                "time": 10000,
                "duration": 2500,
                "text": "就在原點",
                "syllabus": [
                    { "time": 10000, "duration": 1000, "text": "就在" },
                    { "time": 11000, "duration": 1500, "text": "原點" }
                ]
            }),
            json!({
                "time": 20000,
                "duration": 2000,
                "text": "聊聊是非",
                "syllabus": [
                    { "time": 20000, "duration": 2000, "text": "聊聊是非" }
                ]
            }),
        ];
        let (lrc, word_synced) = convert_lyricsplus_to_enhanced(&arr).expect("enhanced lrc");
        assert!(word_synced);
        assert!(lrc.contains("[00:10.00]<00:10.00>就在<00:11.00>原點<00:12.50>"));
        assert!(lrc.contains("\n[00:12.50]\n[00:20.00]"));
    }
}
