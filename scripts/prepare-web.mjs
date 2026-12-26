import { mkdir, copyFile } from "node:fs/promises";
const files = ["index.html", "styles.css", "app.js", "storage.js", "utils.js", "api.js", "cloud.js", "supabase-config.js", "auth.js", "manifest.json", "sw.js"];
await mkdir("www", { recursive: true });
for (const file of files) {
  try { await copyFile(file, "www/" + file); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}
console.log("PocketTrack web assets copied to www/");
