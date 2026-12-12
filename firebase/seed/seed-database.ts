// Writes the seed data with the Admin SDK. Kept apart from the command-line script so the rules
// tests can seed the test emulator and check that what the seed writes is usable under the rules.
//
// Every document id is fixed (seed-*), so running the seed again resets the demo data instead of
// piling up duplicate notes and logs.
import type { Auth } from "firebase-admin/auth";
import { FieldValue, Timestamp, type DocumentReference, type Firestore, type WriteBatch } from "firebase-admin/firestore";
import type { SeedData, SeedUser } from "./types.ts";

export interface SeedOptions {
  password: string;
  /** Set existing accounts' passwords back to `password`. Only ever on the emulator. */
  resetPasswords: boolean;
  /** Delete everything in the seeded collections first. Only ever on the emulator. */
  wipeFirst?: boolean;
  /**
   * Password for the AI assistant's sign-in (ADR 0010). When set, the seed creates that account
   * with the fixed uid the rules name. It gets no users profile, on purpose.
   */
  aiPassword?: string;
  /** The time the newest note gets; older notes are spaced a minute apart before it. */
  now?: Date;
}

// Firestore takes at most 500 writes per batch.
const BATCH_LIMIT = 400;
const COLLECTIONS = ["users", "equipment", "trackingLogs", "beacons", "locations"];

function errorCode(e: unknown): string | undefined {
  return typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : undefined;
}

async function upsertAuthUser(auth: Auth, user: SeedUser, options: SeedOptions): Promise<string> {
  try {
    const existing = await auth.getUserByEmail(user.email);
    await auth.updateUser(existing.uid, {
      displayName: user.displayName,
      ...(options.resetPasswords ? { password: options.password } : {}),
    });
    return existing.uid;
  } catch (e) {
    if (errorCode(e) !== "auth/user-not-found") throw e;
  }
  const created = await auth.createUser({ email: user.email, displayName: user.displayName, password: options.password });
  return created.uid;
}

/** The assistant's account. Keep the uid in step with aiUid() in firestore.rules and ai/service. */
export const AI_ACCOUNT = { uid: "ai-assistant", email: "ai-assistant@gp.test", displayName: "AI assistant" } as const;

async function upsertAiAccount(auth: Auth, password: string, resetPassword: boolean): Promise<void> {
  try {
    await auth.getUser(AI_ACCOUNT.uid);
    if (resetPassword) await auth.updateUser(AI_ACCOUNT.uid, { password });
    return;
  } catch (e) {
    if (errorCode(e) !== "auth/user-not-found") throw e;
  }
  await auth.createUser({ ...AI_ACCOUNT, password });
}

class BatchWriter {
  private batch: WriteBatch;
  private count = 0;
  private readonly pending: Promise<unknown>[] = [];

  constructor(private readonly db: Firestore) {
    this.batch = db.batch();
  }

  set(ref: DocumentReference, data: Record<string, unknown>): void {
    this.batch.set(ref, data);
    if (++this.count === BATCH_LIMIT) {
      this.pending.push(this.batch.commit());
      this.batch = this.db.batch();
      this.count = 0;
    }
  }

  async commit(): Promise<void> {
    if (this.count > 0) this.pending.push(this.batch.commit());
    await Promise.all(this.pending);
  }
}

/**
 * The seeded collections that already hold documents. The seed overwrites tools, profiles (losing
 * phone numbers) and history by fixed id, so on a real project it only runs while this is empty.
 */
export async function collectionsInUse(db: Firestore): Promise<string[]> {
  const used = await Promise.all(COLLECTIONS.map(async (name) => ((await db.collection(name).limit(1).get()).empty ? null : name)));
  return used.filter((name): name is string => name !== null);
}

/** Seeds Auth and Firestore. Returns the uid each user key got. */
export async function seedDatabase(auth: Auth, db: Firestore, data: SeedData, options: SeedOptions): Promise<Map<string, string>> {
  if (options.wipeFirst) {
    for (const name of COLLECTIONS) await db.recursiveDelete(db.collection(name));
  }

  const uidByKey = new Map<string, string>();
  const nameByKey = new Map(data.users.map((u) => [u.key, u.displayName]));

  for (const user of data.users) {
    const uid = await upsertAuthUser(auth, user, options);
    uidByKey.set(user.key, uid);
    const profileRef = db.doc(`users/${uid}`);
    const existing = await profileRef.get();
    await profileRef.set({
      displayName: user.displayName,
      email: user.email,
      employeeId: user.employeeId,
      role: user.role,
      active: user.active !== false,
      // Keep the original sign-up date when the seed runs again.
      createdAt: existing.exists ? existing.get("createdAt") : FieldValue.serverTimestamp(),
    });
  }

  if (options.aiPassword) await upsertAiAccount(auth, options.aiPassword, options.resetPasswords);

  const adminUid = uidByKey.get("admin");
  if (!adminUid) throw new Error("dummy-data.json needs a user with key 'admin'");
  const holder = (key: string | null) => (key === null ? null : { uid: uidByKey.get(key)!, name: nameByKey.get(key)! });

  const writer = new BatchWriter(db);
  const now = options.now ?? new Date();

  for (const loc of data.locations) {
    writer.set(db.doc(`locations/${loc.id}`), { name: loc.name, zone: loc.zone, position: loc.position });
  }

  for (const item of data.equipment) {
    const issued = holder(item.issuedTo);
    const previous = holder(item.lastUser ?? null);
    // History is only what really moved the tool: the earlier user's issue and return (if any), then
    // the issue that put it in the current holder's hands. No made-up "condition changed" entries.
    // Fixed ids and times keep a second run from adding duplicates.
    const log = (id: string, who: { uid: string; name: string }, action: "issue" | "return", hoursAgo: number) =>
      writer.set(db.doc(`trackingLogs/${id}`), {
        equipmentId: item.id,
        userUid: who.uid,
        userName: who.name,
        action,
        locationId: item.locationId,
        at: Timestamp.fromMillis(now.getTime() - hoursAgo * 3_600_000),
      });
    if (previous) {
      log(`seed-${item.id}-earlier-issue`, previous, "issue", 26);
      log(`seed-${item.id}-earlier-return`, previous, "return", 3);
    }
    if (issued) log(`seed-${item.id}`, issued, "issue", 1);
    const logId = issued ? `seed-${item.id}` : previous ? `seed-${item.id}-earlier-return` : "";

    writer.set(db.doc(`equipment/${item.id}`), {
      name: item.name,
      category: item.category,
      serialNumber: item.serialNumber,
      beaconId: item.beaconId,
      locationId: item.locationId,
      status: issued ? "issued" : "available",
      condition: item.condition,
      holderUid: issued?.uid ?? null,
      holderName: issued?.name ?? null,
      lastUserUid: previous?.uid ?? null,
      lastUserName: previous?.name ?? null,
      lastLogId: logId,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: adminUid,
    });

    if (item.beaconId !== "") writer.set(db.doc(`beacons/${item.beaconId}`), { equipmentId: item.id });
  }

  // Notes get distinct times, oldest first, so "latest two" always shows them in the right order.
  data.conditionNotes.forEach((note, i) => {
    const author = holder(note.author)!;
    const minutesBeforeNow = data.conditionNotes.length - 1 - i;
    writer.set(db.doc(`equipment/${note.equipmentId}/conditionNotes/seed-note-${i + 1}`), {
      authorUid: author.uid,
      authorName: author.name,
      condition: note.condition,
      message: note.message,
      createdAt: Timestamp.fromMillis(now.getTime() - minutesBeforeNow * 60_000),
    });
  });

  await writer.commit();
  return uidByKey;
}

export type AddToolResult = { added: boolean; placeAdded: boolean };

/**
 * Adds one tool from the data file to a database that is already in use, without touching anything
 * that exists: a tool with that id is left exactly as it is, and so is its place. Unlike the seed,
 * this is safe on a project with real data. The tool starts in storage with no history.
 */
export async function addTool(db: Firestore, data: SeedData, equipmentId: string, updatedBy: string): Promise<AddToolResult> {
  const item = data.equipment.find((e) => e.id === equipmentId);
  if (!item) throw new Error(`'${equipmentId}' is not in the data file`);
  if (item.issuedTo !== null) throw new Error(`'${equipmentId}' is issued in the data file; only a tool in storage can be added this way`);
  const place = data.locations.find((l) => l.id === item.locationId);
  if (!place) throw new Error(`the place '${item.locationId}' is not in the data file`);

  return db.runTransaction(async (tx) => {
    const toolRef = db.doc(`equipment/${item.id}`);
    const placeRef = db.doc(`locations/${place.id}`);
    const beaconRef = item.beaconId === "" ? null : db.doc(`beacons/${item.beaconId}`);
    const [tool, existingPlace, beacon] = await Promise.all([tx.get(toolRef), tx.get(placeRef), beaconRef ? tx.get(beaconRef) : null]);
    if (tool.exists) return { added: false, placeAdded: false };
    if (beacon?.exists) throw new Error(`beacon ${item.beaconId} already belongs to '${String(beacon.get("equipmentId"))}'; nothing was written`);
    if (!existingPlace.exists) tx.set(placeRef, { name: place.name, zone: place.zone, position: place.position });
    tx.set(toolRef, {
      name: item.name,
      category: item.category,
      serialNumber: item.serialNumber,
      beaconId: item.beaconId,
      locationId: item.locationId,
      status: "available",
      condition: item.condition,
      holderUid: null,
      holderName: null,
      lastUserUid: null,
      lastUserName: null,
      lastLogId: "",
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy,
    });
    if (beaconRef) tx.set(beaconRef, { equipmentId: item.id });
    return { added: true, placeAdded: !existingPlace.exists };
  });
}
