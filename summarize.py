"""유튜브 채널 새 영상 -> Claude Haiku 요약 -> 텔레그램 전송."""
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

import anthropic
import requests
from youtube_transcript_api import YouTubeTranscriptApi

MODEL = "claude-haiku-5-5"
MAX_VIDEOS_PER_RUN = int(os.environ.get("MAX_VIDEOS_PER_RUN", "5"))  # 한 번에 요약할 최대 영상 수
MAX_TRANSCRIPT_CHARS = int(os.environ.get("MAX_TRANSCRIPT_CHARS", "30000"))  # 긴 영상은 앞부분만 사용
SKIP_SHORTS = True

STATE_FILE = "state.json"
CHANNELS_FILE = "channels.txt"
NS = {
    "a": "http://www.w3.org/2005/Atom",
    "yt": "http://www.youtube.com/xml/schemas/2015",
    "media": "http://search.yahoo.com/mrss/",
}
HEADERS = {"User-Agent": "Mozilla/5.0", "Accept-Language": "ko-KR,ko;q=0.9"}

TG_TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
TG_CHAT_ID = os.environ["TELEGRAM_CHAT_ID"]
client = anthropic.Anthropic()  # ANTHROPIC_API_KEY 환경변수 사용


def load_channels():
    with open(CHANNELS_FILE, encoding="utf-8") as f:
        return [l.strip() for l in f if l.strip() and not l.startswith("#")]


def resolve_channel_id(entry, cache):
    m = re.search(r"(UC[\w-]{22})", entry)
    if m:
        return m.group(1)
    handle = re.search(r"@([\w.\-]+)", entry)
    handle = handle.group(1) if handle else entry
    if handle in cache:
        return cache[handle]
    html = requests.get(f"https://www.youtube.com/@{handle}", headers=HEADERS, timeout=30).text
    m = re.search(r'"externalId":"(UC[\w-]{22})"', html) or re.search(
        r'youtube\.com/channel/(UC[\w-]{22})', html)
    if not m:
        raise RuntimeError(f"채널 ID를 찾지 못했습니다: {entry}")
    cache[handle] = m.group(1)
    return m.group(1)


def fetch_feed(channel_id):
    r = requests.get(f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}",
                     headers=HEADERS, timeout=30)
    r.raise_for_status()
    root = ET.fromstring(r.content)
    channel_name = root.findtext("a:title", default="", namespaces=NS)
    videos = []
    for e in root.findall("a:entry", NS):
        link = e.find("a:link", NS).get("href")
        videos.append({
            "id": e.findtext("yt:videoId", namespaces=NS),
            "title": e.findtext("a:title", namespaces=NS),
            "link": link,
            "published": e.findtext("a:published", namespaces=NS),
            "description": e.findtext("media:group/media:description", default="", namespaces=NS),
        })
    return channel_name, videos  # 최신순


def get_transcript(video_id):
    try:
        t = YouTubeTranscriptApi().fetch(video_id, languages=["ko", "en"])
        return " ".join(s.text for s in t)
    except Exception as e:  # 자막 없음 / 클라우드 IP 차단 등
        print(f"  자막 실패({video_id}): {type(e).__name__}", file=sys.stderr)
        return None


def summarize(video, transcript):
    if transcript:
        partial = len(transcript) > MAX_TRANSCRIPT_CHARS
        source = f"자막{' (앞부분만)' if partial else ''}:\n{transcript[:MAX_TRANSCRIPT_CHARS]}"
    else:
        source = f"자막을 가져오지 못했습니다. 영상 설명:\n{video['description'] or '(없음)'}"
    prompt = (
        f"유튜브 영상 제목: {video['title']}\n\n{source}\n\n"
        "이 영상의 핵심 내용을 한국어로 3~5개의 짧은 글머리표로 요약해 주세요. "
        "언급된 종목, 수치, 전망이 있으면 포함하세요. 요약만 출력하세요."
    )
    resp = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        thinking={"type": "disabled"},
        output_config={"effort": "low"},
        messages=[{"role": "user", "content": prompt}],
    )
    if resp.stop_reason == "refusal":
        return "(요약할 수 없는 내용입니다)"
    text = "".join(b.text for b in resp.content if b.type == "text").strip()
    if not transcript:
        text += "\n\n※ 자막을 못 가져와 영상 설명으로 요약했습니다."
    return text


def send_telegram(text):
    r = requests.post(f"https://api.telegram.org/bot{TG_TOKEN}/sendMessage", json={
        "chat_id": TG_CHAT_ID, "text": text[:4000], "disable_web_page_preview": True,
    }, timeout=30)
    r.raise_for_status()


def main():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            state = json.load(f)
    except FileNotFoundError:
        state = {}
    state.setdefault("seen", {})
    state.setdefault("channel_ids", {})
    budget = MAX_VIDEOS_PER_RUN

    for entry in load_channels():
        try:
            cid = resolve_channel_id(entry, state["channel_ids"])
            name, videos = fetch_feed(cid)
        except Exception as e:
            print(f"[{entry}] 피드 실패: {e}", file=sys.stderr)
            continue
        if SKIP_SHORTS:
            videos = [v for v in videos if "/shorts/" not in v["link"]]
        seen = state["seen"].setdefault(cid, [])
        first_run = not seen
        new = [v for v in videos if v["id"] not in seen]
        if first_run:  # 처음엔 최신 1개만 보내고 나머지는 본 것으로 처리
            seen.extend(v["id"] for v in new[1:])
            new = new[:1]
        for v in reversed(new):  # 오래된 것부터
            if budget <= 0:
                break
            print(f"[{name}] {v['title']}")
            summary = summarize(v, get_transcript(v["id"]))
            send_telegram(f"📺 {name}\n{v['title']}\n\n{summary}\n\n{v['link']}")
            seen.append(v["id"])
            budget -= 1
        state["seen"][cid] = seen[-200:]

    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
