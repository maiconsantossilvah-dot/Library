import test from "node:test";
import assert from "node:assert/strict";
import { artistAppearance, folderTemplate } from "../modules/folder-templates.js";
import { migrateBackup, normalizeFolder } from "../modules/hall-model.js";
import { createLibraryTabs } from "../modules/library-tabs.js";

const resolve = (id, ...folders) => {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  return folderTemplate(id, (key) => byId.get(key));
};

const artistRoot = { id: "a", name: "Qualquer nome", subfolderLayout: "artists" };
const gallery = { id: "b", name: "Mangás", parentId: "a" };
const collection = { id: "c", parentId: "b" };

test("artistas usa apenas a configuração e a distância entre pastas", () => {
  assert.equal(resolve("a", artistRoot, gallery, collection).role, "artist-catalog");
  assert.equal(resolve("b", artistRoot, gallery, collection).role, "artist-gallery");
  assert.equal(resolve("c", artistRoot, gallery, collection).role, "artist-collection");
  assert.equal(resolve("deep", artistRoot, gallery, collection, { id: "deep", parentId: "c" }).role, "artist-collection");
  assert.equal(resolve("b", artistRoot, { ...gallery, parentId: null }).role, "files");
});

test("manga e padrão interrompem a herança e podem abrir outro contexto", () => {
  const manga = { ...gallery, subfolderLayout: "manga" };
  const standard = { ...gallery, subfolderLayout: "standard" };
  const legacyManga = { ...artistRoot, subfolderLayout: "manga" };
  assert.equal(resolve("c", artistRoot, manga, collection).role, "manga-shelf");
  assert.equal(resolve("c", artistRoot, standard, collection).role, "files");
  assert.equal(resolve("c", legacyManga, gallery, collection).role, "manga-shelf");
  assert.equal(resolve("b", legacyManga, { ...gallery, subfolderLayout: "artists" }).role, "artist-catalog");
  assert.equal(resolve("c", artistRoot, { ...gallery, subfolderLayout: "unknown" }, collection).role, "artist-collection");
});

test("herança termina em ciclos, pastas ausentes, excluídas e protegidas", () => {
  assert.equal(resolve("c", { ...collection, parentId: "c" }).role, "files");
  assert.equal(resolve("c", collection).role, "files");
  for (const changes of [{ deletedAt: 1 }, { privateVault: {} }]) {
    assert.equal(resolve("c", { ...artistRoot, ...changes }, gallery, collection).role, "files");
  }
});

test("aparência sanitiza valores e os metadados atravessam a normalização do backup", () => {
  assert.deepEqual(artistAppearance({ layout: "unknown", description: "  X  ", banner: 1 }),
    { layout: "justified", description: "X", banner: false });
  const data = { ...artistRoot, artistAppearance: { layout: "masonry", description: "Estudos", banner: true } };
  assert.deepEqual(normalizeFolder(data).artistAppearance, data.artistAppearance);
  const backup = migrateBackup({ schemaVersion: 4, records: [{ collection: "vault_folders", id: "a", data }] });
  assert.equal(backup.records[0].data.subfolderLayout, "artists");
  assert.deepEqual(backup.records[0].data.artistAppearance, data.artistAppearance);
});



test("o layout temporário da galeria acompanha a pasta no histórico e na sessão", () => {
  const tabs = createLibraryTabs(null, { folderId: "a" });
  tabs.navigate("b");
  tabs.active.artistView = "masonry";
  tabs.navigate("c");
  assert.equal(tabs.active.artistView, "");
  tabs.travel("back");
  assert.equal(tabs.active.artistView, "masonry");
  const restored = createLibraryTabs(tabs.snapshot(true));
  assert.equal(restored.active.folderId, "b");
  assert.equal(restored.active.artistView, "masonry");
});
