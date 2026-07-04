export interface UserProfile {
  id: number;
  name: string;
  city: string;
  mbti: string;
  bio: string;
  ageGroup: string;
  avatarUrl?: string;
  customColor: string;
  coalLevel: number;
  coalXp: number;
  stats: {
    eventsJoined: number;
    matchesSuccess: number;
    peopleMet: number;
  };
}

export interface ApiMatch {
  id: number;
  name: string;
  avatar: string;
  matchRate: number;
  ageGroup: string;
  mbti: string;
  city: string;
  bio: string;
  commonInterests: string[];
  matchType: string;
  status: "pending" | "accepted" | "rejected";
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Request failed");
  }
  return res.json();
}

export const api = {
  getUser: () => request<UserProfile>("/api/user"),

  updateUser: (data: Partial<UserProfile>) =>
    request<UserProfile>("/api/user", { method: "PUT", body: JSON.stringify(data) }),

  getEvents: () => request<import("../types").EventItem[]>("/api/events"),

  createEvent: (data: {
    title: string;
    category: string;
    date?: string;
    location?: string;
    maxCount?: number;
  }) => request<import("../types").EventItem>("/api/events", { method: "POST", body: JSON.stringify(data) }),

  joinEvent: (id: string) =>
    request<import("../types").EventItem>(`/api/events/${id}/join`, { method: "POST" }),

  leaveEvent: (id: string) =>
    request<import("../types").EventItem>(`/api/events/${id}/leave`, { method: "POST" }),

  getMatches: () => request<ApiMatch[]>("/api/matches"),

  getTuesdayMatch: () => request<ApiMatch | null>("/api/matches/tuesday"),

  createTuesdayMatch: () => request<ApiMatch>("/api/matches/tuesday", { method: "POST" }),

  createRandomMatch: () => request<ApiMatch>("/api/matches/random", { method: "POST" }),

  updateMatchStatus: (id: number, status: string) =>
    request<ApiMatch>(`/api/matches/${id}/status`, { method: "PUT", body: JSON.stringify({ status }) }),

  getFriendMessages: (matchId: number) =>
    request<import("../types").ChatMessage[]>(`/api/matches/${matchId}/messages`),

  sendFriendMessage: (matchId: number, content: string) =>
    request<{ userMessage: import("../types").ChatMessage; friendMessage: import("../types").ChatMessage }>(
      `/api/matches/${matchId}/messages`,
      { method: "POST", body: JSON.stringify({ content }) }
    ),

  feedCoalBall: (message: string) =>
    request<{ text: string; coalLevel: number; coalXp: number; xpGained: number }>("/api/feed", {
      method: "POST",
      body: JSON.stringify({ message }),
    }),

  health: () => request<{ status: string; database: string }>("/api/health"),
};
