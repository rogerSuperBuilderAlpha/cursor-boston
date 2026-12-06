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
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

const PROJECT_ID = "demo-cursor-boston-rules";
const RULES_PATH = resolve(process.cwd(), "config/firebase/firestore.rules");

describe("Firestore rules: badge trust boundaries", () => {
  let testEnv: RulesTestEnvironment | null = null;

  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync(RULES_PATH, "utf8"),
      },
    });
  });

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }
    await testEnv.clearFirestore();
  });

  it("allows owner create with safe initial values, but blocks owner status escalation", async () => {
    const uid = "user-speaker";
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }

    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const submissionRef = doc(ownerDb, "talkSubmissions", "submission-1");

    await assertSucceeds(
      setDoc(submissionRef, {
        userId: uid,
        status: "pending",
        title: "Intro to Cursor",
        description: "A practical talk",
        category: "workshop",
        duration: "15-20 min",
        experience: "beginner",
      })
    );

    await assertSucceeds(
      updateDoc(submissionRef, {
        title: "Intro to Cursor (updated)",
      })
    );

    await assertFails(
      updateDoc(submissionRef, {
        status: "completed",
      })
    );
  });

  it("allows owner registration safe lifecycle but blocks attendance status escalation", async () => {
    const uid = "user-regular";
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }

    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const registrationRef = doc(ownerDb, "eventRegistrations", "user-regular_event-1");

    await assertSucceeds(
      setDoc(registrationRef, {
        id: "user-regular_event-1",
        eventId: "event-1",
        eventTitle: "Community Meetup",
        userId: uid,
        userEmail: "user@example.com",
        userName: "Regular User",
        source: "manual",
        status: "registered",
      })
    );

    await assertSucceeds(
      updateDoc(registrationRef, {
        userName: "Regular User (updated)",
      })
    );

    await assertSucceeds(
      updateDoc(registrationRef, {
        status: "cancelled",
      })
    );

    await assertSucceeds(
      updateDoc(registrationRef, {
        status: "registered",
      })
    );

    await assertFails(
      updateDoc(registrationRef, {
        status: "attended",
      })
    );
  });

  it("allows safe user profile edits, but blocks client pullRequestsCount writes", async () => {
    const uid = "user-contributor";
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }

    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const userRef = doc(ownerDb, "users", uid);

    await assertSucceeds(
      setDoc(userRef, {
        uid,
        displayName: "Contributor User",
        visibility: { isPublic: false },
        bio: "Initial bio",
      })
    );

    await assertSucceeds(
      updateDoc(userRef, {
        bio: "Updated bio",
      })
    );

    await assertFails(
      updateDoc(userRef, {
        pullRequestsCount: 1,
      })
    );

    await assertFails(
      updateDoc(userRef, {
        hackASprint2026ShowcaseBadge: true,
      })
    );

    await assertFails(
      updateDoc(userRef, {
        hackASprint2026ShowcaseAwards: ["judgesWinner"],
      })
    );

    const userWithCounterRef = doc(
      testEnv.authenticatedContext("user-contributor-2").firestore(),
      "users",
      "user-contributor-2"
    );
    await assertFails(
      setDoc(userWithCounterRef, {
        uid: "user-contributor-2",
        displayName: "Counter Setter",
        visibility: { isPublic: false },
        pullRequestsCount: 999,
      })
    );

    await assertFails(
      updateDoc(userRef, {
        hackASprint2026Unlocked: true,
      })
    );

    await assertFails(
      updateDoc(userRef, {
        hackASprint2026CreditEmailSentAt: new Date(),
      })
    );
  });

  it("hackathonASprint2026ParticipantScores: client read/write denied", async () => {
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }
    const uid = "peer-score-user";
    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const ref = doc(
      ownerDb,
      "hackathonASprint2026ParticipantScores",
      "hack-a-sprint-2026__user-xyz"
    );
    await assertFails(getDoc(ref));
    await assertFails(
      setDoc(ref, {
        eventId: "hack-a-sprint-2026",
        userId: uid,
        scores: { octocat: 9 },
      })
    );
  });

  it("hackathonShowcaseVotes: authenticated read allowed, client write denied", async () => {
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }
    const uid = "vote-reader";
    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const voteRef = doc(ownerDb, "hackathonShowcaseVotes", "doc-showcase-1");
    await assertSucceeds(getDoc(voteRef));
    await assertFails(
      setDoc(voteRef, {
        eventId: "hack-a-sprint-2026",
        channel: "community",
        submissionId: "octocat",
        userId: uid,
        value: 1,
      })
    );
  });

  it("hackathonEventSignups: client read/write denied", async () => {
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }
    const uid = "signup-user";
    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const ref = doc(ownerDb, "hackathonEventSignups", "hack-a-sprint-2026__user-1");
    await assertFails(getDoc(ref));
    await assertFails(
      setDoc(ref, {
        eventId: "hack-a-sprint-2026",
        userId: uid,
        signedUpAt: new Date(),
      })
    );
  });

  it("blocks a user from writing isAdmin on their own profile", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const uid = "user-admin-flag";
    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const userRef = doc(ownerDb, "users", uid);

    await assertFails(
      setDoc(userRef, {
        uid,
        displayName: "Flag Setter",
        visibility: { isPublic: false },
        isAdmin: true,
      })
    );

    await assertSucceeds(
      setDoc(userRef, {
        uid,
        displayName: "Flag Setter",
        visibility: { isPublic: false },
      })
    );

    await assertFails(updateDoc(userRef, { isAdmin: true }));
  });

  it("eventRequests: create is bound to the caller and userId cannot be reassigned", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const owner = testEnv.authenticatedContext("owner").firestore();
    const other = testEnv.authenticatedContext("other").firestore();
    const guest = testEnv.unauthenticatedContext().firestore();
    const requestRef = doc(owner, "eventRequests", "req-1");

    await assertFails(
      setDoc(doc(guest, "eventRequests", "req-guest"), {
        userId: "owner",
        title: "Guest request",
      })
    );

    await assertFails(
      setDoc(requestRef, {
        userId: "other",
        title: "Spoofed request",
      })
    );

    await assertSucceeds(
      setDoc(requestRef, {
        userId: "owner",
        title: "Real request",
        status: "pending",
      })
    );

    await assertFails(updateDoc(requestRef, { userId: "other" }));
    await assertFails(updateDoc(doc(other, "eventRequests", "req-1"), { title: "Hijack" }));
    await assertSucceeds(getDoc(requestRef));
    await assertFails(getDoc(doc(other, "eventRequests", "req-1")));
  });

  it("emailLookup: client read and write are denied", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const ownerDb = testEnv.authenticatedContext("reader").firestore();
    const guestDb = testEnv.unauthenticatedContext().firestore();
    const ref = doc(ownerDb, "emailLookup", "person@example.com");

    await assertFails(getDoc(ref));
    await assertFails(setDoc(ref, { uid: "reader" }));
    await assertFails(getDoc(doc(guestDb, "emailLookup", "person@example.com")));
  });

  it("pair_sessions: a participant can update only their own notes and legal status", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const sessionId = "session-1";
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "pair_sessions", sessionId), {
        participantIds: ["user-a", "user-b"],
        sessionType: "build-together",
        status: "scheduled",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });

    const a = testEnv.authenticatedContext("user-a").firestore();
    const b = testEnv.authenticatedContext("user-b").firestore();
    const stranger = testEnv.authenticatedContext("user-c").firestore();
    const sessionA = doc(a, "pair_sessions", sessionId);

    await assertFails(
      updateDoc(sessionA, {
        status: "completed",
        updatedAt: new Date(),
      })
    );

    await assertSucceeds(
      updateDoc(sessionA, {
        status: "in-progress",
        startedAt: new Date(),
        updatedAt: new Date(),
      })
    );

    await assertSucceeds(
      updateDoc(sessionA, {
        status: "completed",
        completedAt: new Date(),
        updatedAt: new Date(),
        "notes.user-a": { whatWeWorkedOn: "rules", whatILearned: "allowlists" },
      })
    );

    await assertFails(
      updateDoc(doc(b, "pair_sessions", sessionId), {
        updatedAt: new Date(),
        "notes.user-a": { whatWeWorkedOn: "overwrite", whatILearned: "no" },
      })
    );

    await assertFails(
      updateDoc(sessionA, {
        participantIds: ["user-a", "user-c"],
        updatedAt: new Date(),
      })
    );

    await assertFails(
      updateDoc(doc(stranger, "pair_sessions", sessionId), {
        updatedAt: new Date(),
      })
    );
  });

  it("hackathonTeams: create is a solo team at zero wins, and client updates are denied", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const owner = testEnv.authenticatedContext("captain").firestore();
    const teamRef = doc(owner, "hackathonTeams", "team-1");

    await assertFails(
      setDoc(teamRef, {
        hackathonId: "hack-1",
        memberIds: ["captain", "plant"],
        createdBy: "captain",
        createdAt: new Date(),
        wins: 0,
      })
    );

    await assertFails(
      setDoc(teamRef, {
        hackathonId: "hack-1",
        memberIds: ["captain"],
        createdBy: "captain",
        createdAt: new Date(),
        wins: 1,
      })
    );

    await assertSucceeds(
      setDoc(teamRef, {
        hackathonId: "hack-1",
        memberIds: ["captain"],
        createdBy: "captain",
        createdAt: new Date(),
        wins: 0,
      })
    );

    await assertFails(updateDoc(teamRef, { wins: 3 }));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), "hackathonTeams", "team-1")));
    await assertSucceeds(getDoc(teamRef));
  });

  it("admin-only event collections deny client read and write", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const db = testEnv.authenticatedContext("member").firestore();
    const names = [
      "grokBuildBoston2027Votes",
      "grokBuildBoston2027Themes",
      "grokBuildBoston2027Meta",
      "summerCohortApplications",
      "summerCohortVotes",
      "summerCohortIntakeSurveys",
    ];
    for (const name of names) {
      const ref = doc(db, name, "member");
      await assertFails(getDoc(ref));
      await assertFails(setDoc(ref, { uid: "member" }));
    }
  });

  it("pullRequests: only the owning user can read", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "pullRequests", "pr-1"), {
        userId: "author",
        state: "merged",
        number: 1,
      });
    });

    const author = testEnv.authenticatedContext("author").firestore();
    const other = testEnv.authenticatedContext("other").firestore();
    await assertSucceeds(getDoc(doc(author, "pullRequests", "pr-1")));
    await assertFails(getDoc(doc(other, "pullRequests", "pr-1")));
    await assertFails(setDoc(doc(author, "pullRequests", "pr-2"), { userId: "author" }));
  });

  it("hackathonPool: a user can read only their own row", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const owner = testEnv.authenticatedContext("owner").firestore();
    const other = testEnv.authenticatedContext("other").firestore();
    await assertSucceeds(
      setDoc(doc(owner, "hackathonPool", "owner_hack-1"), {
        userId: "owner",
        hackathonId: "hack-1",
      })
    );
    await assertSucceeds(getDoc(doc(owner, "hackathonPool", "owner_hack-1")));
    await assertFails(getDoc(doc(other, "hackathonPool", "owner_hack-1")));
  });

  it("hackathonTeams: only members can read a team", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "hackathonTeams", "team-shared"), {
        hackathonId: "hack-1",
        memberIds: ["captain", "mate"],
        createdBy: "captain",
        wins: 0,
      });
    });

    const captain = testEnv.authenticatedContext("captain").firestore();
    const stranger = testEnv.authenticatedContext("stranger").firestore();
    await assertSucceeds(getDoc(doc(captain, "hackathonTeams", "team-shared")));
    await assertFails(getDoc(doc(stranger, "hackathonTeams", "team-shared")));
  });

  it("game_heroes: client read and write are denied, including lore subcollections", async () => {
    if (!testEnv) throw new Error("Firestore rules test environment was not initialized.");
    const db = testEnv.authenticatedContext("player").firestore();
    await assertFails(getDoc(doc(db, "game_heroes", "hero-1")));
    await assertFails(setDoc(doc(db, "game_heroes", "hero-1"), { currentTileId: "t1", stamina: 9 }));
    await assertFails(getDoc(doc(db, "game_heroes", "hero-1", "events", "e1")));
    await assertFails(getDoc(doc(db, "game_heroes", "hero-1", "chapters", "c1")));
    await assertFails(getDoc(doc(db, "game_heroes", "hero-1", "epitaphs", "p1")));
  });

  it("hackathonShowcaseVotes: unauthenticated read denied", async () => {
    if (!testEnv) {
      throw new Error(
        "Firestore rules test environment was not initialized. Run via firebase emulators:exec."
      );
    }
    const guestDb = testEnv.unauthenticatedContext().firestore();
    const voteRef = doc(guestDb, "hackathonShowcaseVotes", "doc-showcase-2");
    await assertFails(getDoc(voteRef));
  });
});
