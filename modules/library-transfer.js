import { ROOT_ID } from "./library-tabs.js";
import { allRecords, updateCatalogBatch } from "./local-store.js";

const FILE_COLLECTION = "vault_files";
const FOLDER_COLLECTION = "vault_folders";
const nameKey = (name) =>
  String(name || "")
    .trim()
    .normalize("NFC")
    .toLocaleLowerCase("pt-BR");
function parentOf(row) {
  const id =
    row.collection === FOLDER_COLLECTION
      ? row.data.parentId
      : row.data.folderId;
  return id === ROOT_ID ? null : id || null;
}

function indexCatalog(rows) {
  const records = new Map();
  const namesByParent = new Map();
  for (const row of rows) {
    if (
      row.removed ||
      row.data?.privateVault ||
      row.data?.deletedAt ||
      ![FILE_COLLECTION, FOLDER_COLLECTION].includes(row.collection)
    )
      continue;
    records.set(row.key, row);
    const parentId = parentOf(row);
    const names = namesByParent.get(parentId) || new Set();
    names.add(nameKey(row.data.name));
    namesByParent.set(parentId, names);
  }
  return { records, namesByParent };
}

function validateMove(index, row, folderId) {
  const target =
    folderId && index.records.get(FOLDER_COLLECTION + "/" + folderId);
  if (folderId && !target)
    throw new Error("A pasta de destino não está disponível.");
  if (row.collection === FOLDER_COLLECTION) {
    const visited = new Set([row.id]);
    let cursor = target;
    while (cursor) {
      if (visited.has(cursor.id))
        throw new Error(
          "Uma pasta não pode ser movida para si mesma ou para uma subpasta.",
        );
      visited.add(cursor.id);
      const parentId = parentOf(cursor);
      cursor =
        parentId && index.records.get(FOLDER_COLLECTION + "/" + parentId);
    }
  }
  const name = row.data.name;
  if (index.namesByParent.get(folderId)?.has(nameKey(name)))
    throw new Error(`Já existe um item chamado “${name}” no destino.`);
  return target && { ...target.data, id: target.id };
}

async function rollback(moves, errors) {
  for (const { undo, name } of moves.reverse()) {
    try {
      await undo();
    } catch (error) {
      errors.push(
        `Não foi possível reverter “${name}” no Drive. ${error.message}`,
      );
    }
  }
}

export async function moveLibraryCatalogItems(
  db,
  { kind, ids },
  folderId,
  { move, validate },
) {
  const collection = kind === "folder" ? FOLDER_COLLECTION : FILE_COLLECTION;
  const index = indexCatalog(await allRecords(db));
  const pending = [];
  const remoteMoves = [];
  const errors = [];

  for (const id of new Set(ids)) {
    const row = index.records.get(collection + "/" + id);
    if (!row) {
      errors.push("Um item de origem não está mais disponível.");
      continue;
    }
    if (parentOf(row) === folderId) continue;
    const staged = [];
    try {
      const target = validateMove(index, row, folderId);
      const name = row.data.name;
      await move(kind, { ...row.data, id: row.id }, target, (undo) =>
        staged.push({ undo, name }),
      );
      const names = index.namesByParent.get(folderId) || new Set();
      names.add(nameKey(name));
      index.namesByParent.set(folderId, names);
      remoteMoves.push(...staged);
      pending.push({
        collection,
        id,
        revision: row.revision,
        data: kind === "folder" ? { parentId: folderId } : { folderId },
      });
    } catch (error) {
      await rollback(staged, errors);
      errors.push(error.message);
    }
  }

  if (!pending.length) return { movedIds: [], errors };
  let committed = false;
  try {
    await updateCatalogBatch(db, pending, {
      validate(rows) {
        const current = indexCatalog(rows);
        for (const change of pending) {
          const key = change.collection + "/" + change.id;
          const row = current.records.get(key);
          if (!row || change.revision !== row.revision)
            throw new Error(
              "O catálogo mudou durante a transferência. Tente novamente.",
            );
          const target = validateMove(current, row, folderId);
          validate(kind, { ...row.data, id: row.id }, target);
        }
      },
      onCommit() {
        committed = true;
      },
    });
  } catch (error) {
    errors.push(error.message);
    if (!committed) await rollback(remoteMoves, errors);
  }
  return { movedIds: committed ? pending.map((row) => row.id) : [], errors };
}
