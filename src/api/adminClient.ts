export interface AdminUser {
  id: number;
  name: string;
  city: string;
  mbti: string;
  bio: string;
  ageGroup: string;
  avatarUrl?: string;
  customColor: string;
  themeLabel: string;
  coalLevel: number;
  coalXp: number;
  profileComplete: number;
  createdAt?: string;
  updatedAt?: string;
  stats?: {
    eventsJoined: number;
    matchesSuccess: number;
    peopleMet: number;
  };
}

export interface AdminUserListResponse {
  total: number;
  users: AdminUser[];
}

const COLOR_PRESETS = [
  { color: "#D9FF00", label: "荧光极客" },
  { color: "#FF7E67", label: "蜜桃汽水" },
  { color: "#00F5D4", label: "极光星海" },
  { color: "#C77DFF", label: "薰衣草迷雾" },
];

function getAdminToken(): string {
  return sessionStorage.getItem("adminToken") || "";
}

function adminRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getAdminToken();
  return fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options?.headers || {}),
    },
  }).then(async (res) => {
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || "Request failed");
    }
    return res.json();
  });
}

export { COLOR_PRESETS, getAdminToken };

export const adminApi = {
  listUsers: (q?: string) =>
    adminRequest<AdminUserListResponse>(`/api/admin/users${q ? `?q=${encodeURIComponent(q)}` : ""}`),

  getUser: (id: number) => adminRequest<AdminUser>(`/api/admin/users/${id}`),

  updateUser: (id: number, data: Partial<AdminUser>) =>
    adminRequest<AdminUser>(`/api/admin/users/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  createUser: (data: Partial<AdminUser>) =>
    adminRequest<AdminUser>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  deleteUser: (id: number) =>
    adminRequest<{ ok: boolean; id: number }>(`/api/admin/users/${id}`, { method: "DELETE" }),
};
