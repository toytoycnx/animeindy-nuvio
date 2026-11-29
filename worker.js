const SITE = "https://indy-anime.net";
const HOST = new URL(SITE).hostname;
const ADDON_ID = "th.animeindy.nuvio";
const VERSION = "1.0.3";
const PAGE_SIZE = 20;

const CATALOGS = [
  { id: "latest", name: "อนิเมะตอนล่าสุด", path: "/" },
  { id: "top50", name: "TOP 50 อนิเมะ", path: "/top-50-anime/" },
  { id: "dub", name: "อนิเมะพากย์ไทย", path: "/lang/dub-tha-ani/" },
  { id: "sub", name: "อนิเมะซับไทย", path: "/lang/sub-thai/" },
  { id: "all", name: "อนิเมะทั้งหมด", path: "/anime/" }
];

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; AnimeIndyNuvio/1.0.3)",
  "Accept": "text/html,application/xhtml+xml"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "public, max-age=180"
    }
  });
}

function encodeId(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Id(value) {
  try {
    let base64 = String(value).replace(/-/g, "+").replace(/_/g, "/");
    while (base64.length % 4) base64 += "=";
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

function safeSiteUrl(value) {
  try {
    const url = new URL(value, SITE);
    return url.protocol === "https:" && url.hostname === HOST ? url.href : "";
  } catch {
    return "";
  }
}

function attr(tag, names) {
  for (const name of names) {
    const re = new RegExp("\\b" + name + "\\s*=\\s*([\"'])(.*?)\\1", "i");
    const match = tag.match(re);
    if (match) return match[2];
  }
  return "";
}

function cleanText(value) {
  return String(value || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchPage(pathOrUrl) {
  const target = safeSiteUrl(pathOrUrl);
  if (!target) throw new Error("Invalid source URL");
  const response = await fetch(target, { headers: HEADERS, redirect: "follow" });
  if (!safeSiteUrl(response.url)) throw new Error("Redirected outside source website");
  if (!response.ok) throw new Error("Website returned HTTP " + response.status);
  return response.text();
}

/*
 * The previous parser treated every text link as an anime entry. On the
 * source homepage this included navigation links such as studios, years,
 * schedule and status. Anime cards are image links, so this parser now
 * requires a real poster image and uses its alt text as a title fallback.
 */
function extractItems(html) {
  const results = [];
  const seen = new Set();
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = re.exec(html)) !== null) {
    const href = safeSiteUrl(attr(match[1], ["href"]));
    if (!href || seen.has(href)) continue;

    const url = new URL(href);
    const path = url.pathname.toLowerCase().replace(/\/+$/, "") || "/";
    const blockedPaths = [
      "/", "/schedule", "/anime", "/top-50-anime", "/hentai"
    ];
    if (
      blockedPaths.includes(path) ||
      /^\/(lang|studio|years|tag|category|page|author|genre|status)(\/|$)/.test(path) ||
      /\/(wp-content|wp-admin)(\/|$)/.test(path)
    ) continue;

    const imgMatch = match[2].match(/<img\b[^>]*>/i);
    if (!imgMatch) continue;

    const imageTag = imgMatch[0];
    const posterValue = attr(imageTag, [
      "data-src", "data-lazy-src", "data-original", "data-original-src", "src"
    ]);
    const poster = safeSiteUrl(posterValue);
    if (!poster) continue;

    const imageAlt = attr(imageTag, ["alt", "title"]);
    const title = cleanText(
      imageAlt ||
      attr(match[1], ["title", "aria-label"]) ||
      match[2]
    );
    if (!title || title.length < 2) continue;
    if (/^(image|poster|thumbnail)$/i.test(title)) continue;

    seen.add(href);
    results.push({
      id: encodeId(href),
      type: "series",
      name: title,
      poster,
      posterShape: "poster"
    });
  }

  return results;
}

async function catalog(id, extra) {
  const config = CATALOGS.find(item => item.id === id);
  if (!config) return { metas: [] };

  const params = new URLSearchParams(extra || "");
  const search = (params.get("search") || "").trim();
  const skip = Math.max(0, Number.parseInt(params.get("skip") || "0", 10) || 0);
  const page = Math.floor(skip / PAGE_SIZE) + 1;
  const offset = skip % PAGE_SIZE;
  let path = config.path;

  if (search) {
    path = "/?s=" + encodeURIComponent(search);
  } else if (page > 1) {
    path = path.replace(/\/$/, "") + "/page/" + page + "/";
  }

  let items = extractItems(await fetchPage(path));

  if (search) {
    const term = search.toLocaleLowerCase();
    items = items.filter(item => item.name.toLocaleLowerCase().includes(term));
  }

  return { metas: items.slice(offset, offset + PAGE_SIZE) };
}

async function metadata(id) {
  const url = safeSiteUrl(decodeBase64Id(id));
  if (!url) return { meta: null };

  const html = await fetchPage(url);
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = cleanText(h1 ? h1[1] : (titleTag ? titleTag[1] : "Anime")) || "Anime";

  const ogImage = html.match(/<meta\b(?=[^>]*\bproperty\s*=\s*["']og:image["'])[^>]*>/i);
  const imageTag = html.match(/<img\b[^>]*>/i);
  const poster = ogImage
    ? safeSiteUrl(attr(ogImage[0], ["content"]))
    : (imageTag ? safeSiteUrl(attr(imageTag[0], ["data-src", "data-lazy-src", "src"])) : "");

  const descTag = html.match(/<meta\b(?=[^>]*\bname\s*=\s*["']description["'])[^>]*>/i);
  const description = descTag ? cleanText(attr(descTag[0], ["content"])) : "";

  const videos = [];
  const seen = new Set();
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = re.exec(html)) !== null && videos.length < 300) {
    const episodeUrl = safeSiteUrl(attr(match[1], ["href"]));
    const episodeTitle = cleanText(attr(match[1], ["title"]) || match[2]);
    if (!episodeUrl || !/(ตอนที่|episode|ep\.?\s*\d+)/i.test(episodeTitle) || seen.has(episodeUrl)) continue;

    seen.add(episodeUrl);
    const number = episodeTitle.match(/(?:ตอนที่|episode|ep\.?\s*)(\d+(?:\.\d+)?)/i);
    videos.push({
      id: encodeId(episodeUrl),
      title: episodeTitle,
      season: 1,
      episode: number ? Number(number[1]) : videos.length + 1,
      available: true
    });
  }

  videos.sort((a, b) => a.episode - b.episode);

  return {
    meta: {
      id,
      type: "series",
      name: title,
      ...(poster ? { poster } : {}),
      description,
      videos
    }
  };
}

async function stream(id) {
  const url = safeSiteUrl(decodeBase64Id(id));
  if (!url) return { streams: [] };

  return {
    streams: [{
      name: "ANIMEiNDY",
      title: "เปิดหน้าตอนบนเว็บไซต์ ANIMEiNDY",
      externalUrl: url
    }]
  };
}

function manifest() {
  return {
    id: ADDON_ID,
    version: VERSION,
    name: "ANIMEiNDY",
    description: "Anime catalog from ANIMEiNDY",
    types: ["series"],
    idPrefixes: [],
    resources: [
      "catalog",
      { name: "meta", types: ["series"] },
      { name: "stream", types: ["series"] }
    ],
    catalogs: CATALOGS.map(item => ({
      type: "series",
      id: item.id,
      name: item.name,
      extra: [{ name: "search" }, { name: "skip" }],
      pageSize: PAGE_SIZE
    }))
  };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    if (request.method !== "GET") {
      return json({ error: "Method not allowed" }, 405);
    }

    try {
      if (path === "/") {
        return json({ addon: "ANIMEiNDY", version: VERSION, status: "running" });
      }
      if (path === "/manifest.json") {
        return json(manifest());
      }

      let match = path.match(/^\/catalog\/series\/([^/]+)(?:\/([^/]+))?\.json$/);
      if (match) {
        return json(await catalog(
          decodeURIComponent(match[1]),
          match[2] ? decodeURIComponent(match[2]) : ""
        ));
      }

      match = path.match(/^\/meta\/series\/([^/]+)\.json$/);
      if (match) {
        return json(await metadata(decodeURIComponent(match[1])));
      }

      match = path.match(/^\/stream\/series\/([^/]+)\.json$/);
      if (match) {
        return json(await stream(decodeURIComponent(match[1])));
      }

      return json({ error: "Not found" }, 404);
    } catch (error) {
      return json({
        error: "Addon error",
        message: String(error?.message || error)
      }, 502);
    }
  }
};
