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

const PROJECT_ID = "demo-cursor-boston-rtdb-rules";
const RULES_PATH = resolve(process.cwd(), "config/firebase/database.rules.json");

describe("Realtime Database rules: live sessions", () => {
  let testEnv: RulesTestEnvironment | null = null;

  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      database: {
        rules: readFileSync(RULES_PATH, "utf8"),
      },
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    if (!testEnv) throw new Error("Realtime Database rules test environment was not initialized.");
    await testEnv.clearDatabase();
  });

  it("allows reading a live session and queue, and denies writes and other paths", async () => {
    if (!testEnv) throw new Error("Realtime Database rules test environment was not initialized.");
    const guest = testEnv.unauthenticatedContext().database();
    const member = testEnv.authenticatedContext("member").database();

    await assertSucceeds(guest.ref("live_sessions/session-1").once("value"));
    await assertSucceeds(guest.ref("live_queue_entries/session-1").once("value"));
    await assertFails(guest.ref("live_sessions/session-1").set({ title: "nope" }));
    await assertFails(member.ref("live_queue_entries/session-1").set({ order: [] }));
    await assertFails(guest.ref("secret").once("value"));
    await assertFails(member.ref("secret").set({ leak: true }));
  });
});
