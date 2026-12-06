/**
 * @jest-environment node
 */

import { NextRequest } from "next/server";
import { POST } from "@/app/api/notify-admin/event/route";
import { checkRateLimit } from "@/lib/rate-limit";
import { getVerifiedUser } from "@/lib/server-auth";

const mockSendEmail = jest.fn().mockResolvedValue(undefined);

jest.mock("@/lib/mailgun", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

jest.mock("@/lib/rate-limit", () => ({
  checkRateLimit: jest.fn(() => ({ success: true })),
  getClientIdentifier: () => "test-client",
}));

jest.mock("@/lib/server-auth", () => ({
  getVerifiedUser: jest.fn(),
}));

const mockGetVerifiedUser = getVerifiedUser as jest.MockedFunction<typeof getVerifiedUser>;
const mockCheckRateLimit = checkRateLimit as jest.MockedFunction<typeof checkRateLimit>;

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/notify-admin/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validBody = {
  name: "Jane Doe",
  email: "jane@example.com",
  title: "React Meetup",
  organization: "Acme Corp",
  eventType: "meetup",
  description: "A fun event",
  userId: "user-1",
};

describe("POST /api/notify-admin/event", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckRateLimit.mockReturnValue({ success: true, remaining: 4, resetTime: Date.now() + 1000 });
    mockGetVerifiedUser.mockResolvedValue({ uid: "user-1" } as Awaited<ReturnType<typeof getVerifiedUser>>);
  });

  it("returns 400 for missing required fields", async () => {
    const res = await POST(makeRequest({ name: "Jane" }));
    expect(res.status).toBe(400);
  });

  it("returns 401 when the caller is not signed in", async () => {
    mockGetVerifiedUser.mockResolvedValue(null);
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(401);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns 403 when userId is not the signed-in user", async () => {
    mockGetVerifiedUser.mockResolvedValue({ uid: "someone-else" } as Awaited<ReturnType<typeof getVerifiedUser>>);
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(403);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("sends email and returns 200 on success", async () => {
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: expect.stringContaining("React Meetup"),
      })
    );
  });

  it("returns 500 when email sending fails", async () => {
    mockSendEmail.mockRejectedValueOnce(new Error("SMTP error"));
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
  });
});
