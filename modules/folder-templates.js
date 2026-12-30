const types = new Set(["artists", "manga", "standard"]);
const layouts = new Set(["justified", "masonry", "grid"]);
const conventional = Object.freeze({ template: "standard", role: "files" });

// Keep the existing field as the inheritance boundary. Older clients can
// ignore the artists value, and explicit manga/standard nodes still win.
export function folderTemplate(folderId, getFolder) {
  const visited = new Set();
  let depth = 0;
  for (let folder = getFolder(folderId); folder; folder = getFolder(folder.parentId)) {
    if (folder.deletedAt || folder.privateVault || visited.has(folder.id)) break;
    visited.add(folder.id);
    const template = folder.subfolderLayout;
    if (types.has(template)) {
      const role = template === "artists"
        ? ["artist-catalog", "artist-gallery"][depth] || "artist-collection"
        : template === "manga" ? "manga-shelf" : "files";
      return { template, role };
    }
    depth++;
  }
  return conventional;
}

export function artistLayout(value) {
  return layouts.has(value) ? value : "justified";
}

export function artistAppearance(value) {
  return {
    layout: artistLayout(value?.layout),
    description: typeof value?.description === "string"
      ? value.description.trim().slice(0, 320) : "",
    banner: value?.banner === true,
  };
}
