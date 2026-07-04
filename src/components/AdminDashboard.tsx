import React, { useCallback, useEffect, useState } from "react";
import {
  Search,
  RefreshCw,
  UserPlus,
  Save,
  Trash2,
  Users,
  Shield,
  Loader2,
  X,
} from "lucide-react";
import {
  adminApi,
  AdminUser,
  COLOR_PRESETS,
  getAdminToken,
} from "../api/adminClient";

const AGE_GROUPS = ["95后", "00后", "90后", "85后"];

const emptyForm = (): Partial<AdminUser> => ({
  name: "",
  city: "成都",
  mbti: "INFJ",
  bio: "",
  ageGroup: "95后",
  customColor: "#D9FF00",
  coalLevel: 1,
  coalXp: 0,
});

export default function AdminDashboard() {
  const [tokenInput, setTokenInput] = useState(getAdminToken());
  const [authed, setAuthed] = useState(!!getAdminToken());
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [form, setForm] = useState<Partial<AdminUser>>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await adminApi.listUsers(search.trim() || undefined);
      setUsers(data.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
      if (String(err).includes("未授权")) setAuthed(false);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    if (authed) loadUsers();
  }, [authed, loadUsers]);

  const handleLogin = () => {
    sessionStorage.setItem("adminToken", tokenInput.trim());
    setAuthed(true);
    setError("");
  };

  const openEdit = (user: AdminUser) => {
    setCreating(false);
    setSelected(user);
    setForm({ ...user });
  };

  const openCreate = () => {
    setCreating(true);
    setSelected(null);
    setForm(emptyForm());
  };

  const closePanel = () => {
    setSelected(null);
    setCreating(false);
    setForm(emptyForm());
  };

  const handleSave = async () => {
    if (!form.name?.trim()) {
      setError("昵称不能为空");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (creating) {
        await adminApi.createUser(form);
      } else if (selected) {
        await adminApi.updateUser(selected.id, form);
      }
      closePanel();
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (user: AdminUser) => {
    if (!window.confirm(`确定删除客户「${user.name}」吗？`)) return;
    setError("");
    try {
      await adminApi.deleteUser(user.id);
      if (selected?.id === user.id) closePanel();
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    }
  };

  if (!authed) {
    return (
      <div className="w-full max-w-md mx-auto bg-[#121214] border border-white/10 rounded-2xl p-8 space-y-5">
        <div className="flex items-center gap-3">
          <Shield className="w-6 h-6 text-[#D9FF00]" />
          <div>
            <h2 className="text-lg font-black text-white">嘿！煤球 · 客户管理后台</h2>
            <p className="text-xs text-gray-500 mt-1">请输入管理令牌以访问客户资料</p>
          </div>
        </div>
        <input
          type="password"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder="ADMIN_TOKEN"
          className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-[#D9FF00]/50"
        />
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button
          onClick={handleLogin}
          className="w-full bg-[#D9FF00] text-black font-bold py-3 rounded-xl text-sm"
        >
          进入后台
        </button>
        <p className="text-[10px] text-gray-600 text-center">
          默认令牌见 .env 中 ADMIN_TOKEN
        </p>
      </div>
    );
  }

  const panelOpen = creating || !!selected;

  return (
    <div className="w-full space-y-5 select-none">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-[#D9FF00]" />
            客户资料管理
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            查看与管理小程序用户资料 · 共 {users.length} 位客户
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={openCreate}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D9FF00] text-black text-xs font-bold"
          >
            <UserPlus className="w-3.5 h-3.5" />
            新增客户
          </button>
          <button
            onClick={loadUsers}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-gray-300 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
        </div>
      </div>

      <div className="flex gap-2">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadUsers()}
            placeholder="搜索昵称 / 城市 / MBTI / ID"
            className="w-full bg-[#121214] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white outline-none focus:border-[#D9FF00]/40"
          />
        </div>
        <button
          onClick={loadUsers}
          className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-gray-300"
        >
          搜索
        </button>
      </div>

      {error && (
        <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={`${panelOpen ? "xl:col-span-7" : "xl:col-span-12"} bg-[#121214] border border-white/10 rounded-2xl overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/5 text-gray-400 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">昵称</th>
                  <th className="px-4 py-3">城市</th>
                  <th className="px-4 py-3">MBTI</th>
                  <th className="px-4 py-3">主题</th>
                  <th className="px-4 py-3">完善度</th>
                  <th className="px-4 py-3">等级</th>
                  <th className="px-4 py-3">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {loading && users.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                      <Loader2 className="w-5 h-5 animate-spin inline-block mr-2" />
                      加载中...
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                      暂无客户数据
                    </td>
                  </tr>
                ) : (
                  users.map((user) => (
                    <tr
                      key={user.id}
                      className={`hover:bg-white/5 cursor-pointer ${selected?.id === user.id ? "bg-[#D9FF00]/5" : ""}`}
                      onClick={() => openEdit(user)}
                    >
                      <td className="px-4 py-3 font-mono text-gray-400">{user.id}</td>
                      <td className="px-4 py-3 font-bold text-white">{user.name}</td>
                      <td className="px-4 py-3 text-gray-300">{user.city}</td>
                      <td className="px-4 py-3 font-mono text-[#D9FF00]">{user.mbti}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/20"
                            style={{ backgroundColor: user.customColor }}
                          />
                          {user.themeLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3">{user.profileComplete}%</td>
                      <td className="px-4 py-3">Lv.{user.coalLevel}</td>
                      <td className="px-4 py-3">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(user);
                          }}
                          disabled={user.id === 1}
                          className="p-1.5 rounded-lg hover:bg-red-500/10 text-gray-500 hover:text-red-400 disabled:opacity-30"
                          title={user.id === 1 ? "默认账号不可删" : "删除"}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {panelOpen && (
          <div className="xl:col-span-5 bg-[#121214] border border-white/10 rounded-2xl p-5 space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">
                {creating ? "新增客户" : `编辑客户 #${selected?.id}`}
              </h3>
              <button onClick={closePanel} className="p-1.5 rounded-lg hover:bg-white/5 text-gray-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            <Field label="煤球昵称">
              <input
                value={form.name || ""}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="admin-input"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="城市">
                <input
                  value={form.city || ""}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="admin-input"
                />
              </Field>
              <Field label="MBTI">
                <input
                  value={form.mbti || ""}
                  onChange={(e) => setForm({ ...form, mbti: e.target.value.toUpperCase() })}
                  className="admin-input"
                />
              </Field>
            </div>

            <Field label="年龄段">
              <div className="flex flex-wrap gap-2">
                {AGE_GROUPS.map((age) => (
                  <button
                    key={age}
                    type="button"
                    onClick={() => setForm({ ...form, ageGroup: age })}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border ${
                      form.ageGroup === age
                        ? "bg-[#D9FF00] text-black border-[#D9FF00]"
                        : "bg-white/5 text-gray-400 border-white/10"
                    }`}
                  >
                    {age}
                  </button>
                ))}
              </div>
            </Field>

            <Field label="个性签名">
              <textarea
                value={form.bio || ""}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                rows={3}
                className="admin-input resize-none"
              />
            </Field>

            <Field label="主题色彩">
              <div className="grid grid-cols-4 gap-2">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.color}
                    type="button"
                    onClick={() => setForm({ ...form, customColor: preset.color })}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span
                      className={`w-8 h-8 rounded-full border-2 ${
                        form.customColor?.toUpperCase() === preset.color ? "border-white scale-110" : "border-white/20"
                      }`}
                      style={{ backgroundColor: preset.color }}
                    />
                    <span className="text-[9px] text-gray-400">{preset.label}</span>
                  </button>
                ))}
              </div>
            </Field>

            {!creating && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="煤球等级">
                  <input
                    type="number"
                    min={1}
                    value={form.coalLevel ?? 1}
                    onChange={(e) => setForm({ ...form, coalLevel: Number(e.target.value) })}
                    className="admin-input"
                  />
                </Field>
                <Field label="经验值">
                  <input
                    type="number"
                    min={0}
                    value={form.coalXp ?? 0}
                    onChange={(e) => setForm({ ...form, coalXp: Number(e.target.value) })}
                    className="admin-input"
                  />
                </Field>
              </div>
            )}

            {selected?.stats && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/5">
                <Stat label="参与活动" value={selected.stats.eventsJoined} />
                <Stat label="匹配成功" value={selected.stats.matchesSuccess} />
                <Stat label="认识的人" value={selected.stats.peopleMet} />
              </div>
            )}

            <button
              onClick={handleSave}
              disabled={saving}
              className="w-full flex items-center justify-center gap-2 bg-[#D9FF00] text-black font-bold py-3 rounded-xl text-sm disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? "保存中..." : "保存资料"}
            </button>
          </div>
        )}
      </div>

      <style>{`
        .admin-input {
          width: 100%;
          background: #1c1c1e;
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 10px;
          padding: 10px 12px;
          font-size: 12px;
          color: #fff;
          outline: none;
        }
        .admin-input:focus {
          border-color: rgba(217,255,0,0.4);
        }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{label}</label>
      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="text-center bg-white/5 rounded-xl py-2">
      <p className="text-base font-black text-white">{value}</p>
      <p className="text-[9px] text-gray-500">{label}</p>
    </div>
  );
}
