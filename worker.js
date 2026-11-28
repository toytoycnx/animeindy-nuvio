const SITE = "https://indy-anime.net";
const ADDON_ID = "th.animeindy.nuvio";
const VERSION = "1.0.1";

const CATALOGS = [
{ id: "latest", name: "อนิเมะตอนล่าสุด", path: "/" },
{ id: "top50", name: "TOP 50 อนิเมะ", path: "/top-50-anime/" },
{ id: "dub", name: "อนิเมะพากย์ไทย", path: "/lang/dub-tha-ani/" },
{ id: "sub", name: "อนิเมะซับไทย", path: "/lang/sub-thai/" },
{ id: "all", name: "อนิเมะทั้งหมด", path: "/anime/" }
];

const HEADERS = {
"User-Agent": "Mozilla/5.0 (compatible; AnimeIndyNuvio/1.0)",
"Accept": "text/html"
};

function json(data, status = 200) {
return new Response(JSON.stringify(data), {
status,
headers: {
"Content-Type": "application/json; charset=utf-8",
"Access-Control-Allow-Origin": "*",
"Cache-Control": "public, max-age=300"
}
});
}

function decodeId(id) {
try {
return decodeURIComponent(id);
} catch {
return id;
}
}

function encodeId(value) {
const bytes = new TextEncoder().encode(value);
let binary = "";
bytes.forEach(b => binary += String.fromCharCode(b));
return btoa(binary)
.replace(/+/g, "-")
.replace(///g, "_")
.replace(/=+$/, "");
}

function decodeBase64Id(value) {
try {
let s = value.replace(/-/g, "+").replace(/_/g, "/");
while (s.length % 4) s += "=";
const binary = atob(s);
const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
return new TextDecoder().decode(bytes);
} catch {
return "";
}
}

function cleanText(value) {
return (value || "")
.replace(/<[^>]*>/g, " ")
.replace(/ /g, " ")
.replace(/’/g, "'")
.replace(/–/g, "-")
.replace(/&/g, "&")
.replace(/"/g, '"')
.replace(/\s+/g, " ")
.trim();
}

function absoluteUrl(url) {
try {
return new URL(url, SITE).href;
} catch {
return "";
}
}

async function fetchPage(path) {
const response = await fetch(absoluteUrl(path), {
headers: HEADERS,
redirect: "follow"
});

if (!response.ok) {
throw new Error("Website returned " + response.status);
}

return await response.text();
}

function extractItems(html) {
const results = [];
const seen = new Set();

const pattern = /<a\b([^>]href=""'" ([^"']+)["'][^>])>([\s\S]*?)</a>/gi;
let match;

while ((match = pattern.exec(html)) !== null) {
const attrs = match[1];
const href = absoluteUrl(match[2]);
const content = match[3];

if (!href || !href.startsWith(SITE)) continue;
if (seen.has(href)) continue;

const path = new URL(href).pathname;

if (
  path === "/" ||
  path.includes("/lang/") ||
  path.includes("/top-50") ||
  path.includes("/tag/") ||
  path.includes("/category/") ||
  path.includes("/page/")
) continue;

const titleMatch =
  attrs.match(/title=["']([^"']+)["']/i);

const imgMatch =
  content.match(/<img\b[^>]*(?:data-src|src)=["']([^"']+)["']/i);

let title = cleanText(
  titleMatch ? titleMatch[1] : content
);

if (!title && imgMatch) {
  title = "Anime";
}

if (!title || title.length < 2) continue;

const image = imgMatch
  ? absoluteUrl(imgMatch[1])
  : "";

seen.add(href);

results.push({
  id: encodeId(href),
  type: "series",
  name: title,
  poster: image || undefined,
  posterShape: "poster"
});

}

return results;
}

function getCatalog(id) {
return CATALOGS.find(c => c.id === id);
}

async function catalog(id, extra) {
const config = getCatalog(id);
if (!config) return { metas: [] };

let path = config.path;
let search = "";

if (extra) {
const params = new URLSearchParams(extra);
search = params.get("search") || "";
const skip = Number(params.get("skip") || 0);

if (search) {
  path = "/?s=" + encodeURIComponent(search);
} else if (skip > 0) {
  path += "page/" + (Math.floor(skip / 20) + 2) + "/";
}

}

const html = await fetchPage(path);
let items = extractItems(html);

if (search) {
const term = search.toLowerCase();
items = items.filter(x => x.name.toLowerCase().includes(term));
}

const offset = extra
? Number(new URLSearchParams(extra).get("skip") || 0)
: 0;

return {
metas: items.slice(offset, offset + 20)
};
}

async function metadata(id) {
const url = decodeBase64Id(id);
if (!url.startsWith(SITE)) {
return { meta: null };
}

const html = await fetchPage(url);
const titleMatch = html.match(/<h1[^>]>([\s\S]?)</h1>/i);
const imageMatch = html.match(
/<img\b[^>]*(?:data-src|src)=""'" ([^"']+)["']/i
);

const descriptionMatch = html.match(
/<meta\s+name=["']description["']\s+content=""'" ([^"']*)["']/i
);

const title = cleanText(
titleMatch ? titleMatch[1] : "Anime"
);

const videos = [];
const episodePattern =
/<a\b[^>]href=""'" ([^"']+)["'][^>]>([\s\S]*?)</a>/gi;

let match;
let episode = 0;

while ((match = episodePattern.exec(html)) !== null) {
const episodeUrl = absoluteUrl(match[1]);
const textValue = cleanText(match[2]);

if (!episodeUrl.startsWith(SITE)) continue;
if (!/ตอนที่|episode/i.test(textValue)) continue;

episode++;

videos.push({
  id: id + ":" + episode,
  title: textValue || "Episode " + episode,
  season: 1,
  episode: episode,
  available: true,
  overview: "",
  thumbnail: undefined
});

if (videos.length >= 300) break;

}

return {
meta: {
id: id,
type: "series",
name: title,
poster: imageMatch
? absoluteUrl(imageMatch[1])
: undefined,
description: descriptionMatch
? cleanText(descriptionMatch[1])
: "",
videos: videos
}
};
}

async function stream(id) {
const parts = id.split(":");
const baseId = parts[0];
const url = decodeBase64Id(baseId);

if (!url.startsWith(SITE)) {
return { streams: [] };
}

return {
streams: [{
name: "ANIMEiNDY",
title: "เปิดหน้าตอนบนเว็บไซต์",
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
catalogs: CATALOGS.map(c => ({
type: "series",
id: c.id,
name: c.name,
extra: [
{ name: "search" },
{ name: "skip" }
],
pageSize: 20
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

try {
  if (path === "/") {
    return json({
      addon: "ANIMEiNDY",
      version: VERSION,
      status: "running"
    });
  }

  if (path === "/manifest.json") {
    return json(manifest());
  }

  const catalogMatch = path.match(
    /^\/catalog\/series\/([^/]+)(?:\/([^/]+))?\.json$/
  );

  if (catalogMatch) {
    return json(
      await catalog(
        decodeId(catalogMatch[1]),
        catalogMatch[2]
          ? decodeId(catalogMatch[2])
          : ""
      )
    );
  }

  const metaMatch = path.match(
    /^\/meta\/series\/(.+)\.json$/
  );

  if (metaMatch) {
    return json(
      await metadata(decodeId(metaMatch[1]))
    );
  }

  const streamMatch = path.match(
    /^\/stream\/series\/(.+)\.json$/
  );

  if (streamMatch) {
    return json(
      await stream(decodeId(streamMatch[1]))
    );
  }

  return json({ error: "Not found" }, 404);

} catch (error) {
  return json({
    error: "Addon error",
    message: String(error.message || error)
  }, 200);
}

}
};
