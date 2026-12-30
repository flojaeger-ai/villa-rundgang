
const fs = require("fs");
const path = require("path");
const https = require("https");

const MODELS = [
  "sofa_02",
  "sofa_03",
  "modern_arm_chair_01",
  "mid_century_lounge_chair",
  "Ottoman_01",
  "modern_coffee_table_01",
  "modern_coffee_table_02",
  "coffee_table_round_01",
  "side_table_01",
  "dining_table",
  "dining_chair_02",
  "bar_chair_round_01",
  "modern_wooden_cabinet",
  "drawer_cabinet",
  "ClassicNightstand_01",
  "steel_frame_shelves_01",
  "outdoor_table_chair_set_01",
  "modern_ceiling_lamp_01",
  "desk_lamp_arm_01",
  "hanging_industrial_lamp",
  "potted_plant_01",
  "potted_plant_02",
  "potted_plant_04",
  "calathea_orbifolia_01",
  "pachira_aquatica_01",
  "ceramic_vase_01",
  "brass_vase_01",
  "decorative_book_set_01",
  "hanging_picture_frame_01",
  "hanging_picture_frame_02",
  "hanging_picture_frame_03",
  "Lantern_01",
  "wooden_stool_01"
];

const OUT = "/workspace/villa-rundgang/blender/models";
fs.mkdirSync(OUT, { recursive: true });

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { "User-Agent": "VillaWeinberg-Builder/1.0" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return fetchJson(res.headers.location).then(resolve, reject);
      }
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    }).on("error", reject);
  });
}

function downloadFile(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { "User-Agent": "VillaWeinberg-Builder/1.0" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return downloadFile(res.headers.location, dest).then(resolve, reject);
      }
      if (res.statusCode !== 200) return reject(new Error("HTTP " + res.statusCode + " " + url));
      const f = fs.createWriteStream(dest);
      res.pipe(f);
      f.on("finish", () => { f.close(); resolve(); });
    }).on("error", reject);
  });
}

async function fetchModel(id) {
  const dir = path.join(OUT, id);
  const marker = path.join(dir, ".done");
  if (fs.existsSync(marker)) return { id, ok: true, cached: true };
  try {
    const files = await fetchJson("https://api.polyhaven.com/files/" + id);
    const gltfRes = files.gltf && (files.gltf["1k"] || files.gltf["2k"]);
    const gltf = gltfRes && gltfRes.gltf;
    if (!gltf || !gltf.url) return { id, ok: false, err: "no gltf" };
    const mainName = path.basename(new URL(gltf.url).pathname);
    await downloadFile(gltf.url, path.join(dir, mainName));
    const inc = gltf.include || {};
    await Promise.all(
      Object.entries(inc).map(([rel, info]) => downloadFile(info.url, path.join(dir, rel)))
    );
    fs.writeFileSync(marker, mainName);
    return { id, ok: true, file: mainName, count: 1 + Object.keys(inc).length };
  } catch (e) {
    return { id, ok: false, err: e.message };
  }
}

async function main() {
  const results = [];
  const concurrency = 6;
  let idx = 0;
  async function worker() {
    while (idx < MODELS.length) {
      const id = MODELS[idx++];
      const r = await fetchModel(id);
      results.push(r);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const ok = results.filter((r) => r.ok);
  const fail = results.filter((r) => !r.ok);
  console.log("Downloaded OK:", ok.length, "Failed:", fail.length);
  if (fail.length) console.log("Failures:", fail);
}

main();
