/**
 * @jest-environment node
 */

import { readFileSync } from "fs";
import { resolve } from "path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";

const PROJECT_ID = "demo-cursor-boston-storage-rules";
const RULES_PATH = resolve(process.cwd(), "config/firebase/storage.rules");

describe("Storage rules: profile photos", () => {
  let testEnv: RulesTestEnvironment | null = null;

  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      storage: {
        rules: readFileSync(RULES_PATH, "utf8"),
      },
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    if (!testEnv) throw new Error("Storage rules test environment was not initialized.");
    await testEnv.clearStorage();
  });

  function pngBytes(): Uint8Array {
    return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  }

  it("lets a user upload their own image and blocks other paths and owners", async () => {
    if (!testEnv) throw new Error("Storage rules test environment was not initialized.");
    const owner = testEnv.authenticatedContext("owner").storage();
    const other = testEnv.authenticatedContext("other").storage();
    const guest = testEnv.unauthenticatedContext().storage();

    const ownPhoto = owner.ref("profile-photos/owner");
    await assertSucceeds(ownPhoto.put(pngBytes(), { contentType: "image/png" }));
    await assertSucceeds(guest.ref("profile-photos/owner").getMetadata());

    await assertFails(other.ref("profile-photos/owner").put(pngBytes(), { contentType: "image/png" }));
    await assertFails(owner.ref("profile-photos/owner").put(pngBytes(), { contentType: "text/plain" }));
    await assertFails(owner.ref("notes/secret").put(pngBytes(), { contentType: "image/png" }));
    await assertFails(owner.ref("notes/secret").getMetadata());
    await assertFails(guest.ref("notes/secret").getMetadata());
  });

  it("rejects an image at or above 5 MB", async () => {
    if (!testEnv) throw new Error("Storage rules test environment was not initialized.");
    const owner = testEnv.authenticatedContext("owner").storage();
    const tooBig = new Uint8Array(5 * 1024 * 1024);
    await assertFails(
      owner.ref("profile-photos/owner").put(tooBig, { contentType: "image/jpeg" })
    );
  });
});
