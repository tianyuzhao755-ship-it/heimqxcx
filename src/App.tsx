import React, { useState, useEffect, useCallback } from "react";
import { ScreenType } from "./types";
import PhoneSimulator from "./components/PhoneSimulator";
import PlaygroundDashboard from "./components/PlaygroundDashboard";
import AdminDashboard from "./components/AdminDashboard";
import { api, UserProfile } from "./api/client";

const THEMES = [
  {
    id: "neon",
    name: "Cyber Neon",
    chineseName: "荧光极客",
    emoji: "⚡",
    primary: "#D9FF00",
    primaryDark: "#b8d900",
    medium: "#111112",
    light: "#1f1f23",
    bg: "#0A0A0A",
    description: "亮眼的高对比度艺术极客范，契合个性鲜明、有态度的潮流玩家。"
  },
  {
    id: "peach",
    name: "Peach Soda",
    chineseName: "蜜桃汽水",
    emoji: "🍑",
    primary: "#FF7E67",
    primaryDark: "#e5634d",
    medium: "#161212",
    light: "#271f1f",
    bg: "#0d0909",
    description: "暖洋洋的粉桔汽水微醺感，适合轻松、温馨且浪漫友好的社交氛围。"
  },
  {
    id: "aurora",
    name: "Aurora Dream",
    chineseName: "极光星海",
    emoji: "🌌",
    primary: "#00F5D4",
    primaryDark: "#00d1b4",
    medium: "#0a1314",
    light: "#162829",
    bg: "#05090a",
    description: "神秘而治愈的深海极光色，完美凸显 MBTI 灵魂探测与深度精神共鸣。"
  },
  {
    id: "lavender",
    name: "Lavender Mist",
    chineseName: "薰衣草迷雾",
    emoji: "🔮",
    primary: "#C77DFF",
    primaryDark: "#9d4edd",
    medium: "#130e1a",
    light: "#251b33",
    bg: "#09060c",
    description: "极具安全感和包裹感的温柔紫，最适合感性倾诉与深夜慢热陪伴。"
  }
];

const darkenColor = (hex: string, percent = 15) => {
  try {
    let num = parseInt(hex.replace("#", ""), 16),
      amt = Math.round(2.55 * percent),
      R = (num >> 16) - amt,
      G = (num >> 8 & 0x00FF) - amt,
      B = (num & 0x0000FF) - amt;
    return "#" + (0x1000000 + (R < 255 ? R < 0 ? 0 : R : 255) * 0x10000 + (G < 255 ? G < 0 ? 0 : G : 255) * 0x100 + (B < 255 ? B < 0 ? 0 : B : 255)).toString(16).slice(1);
  } catch (e) {
    return hex;
  }
};

export default function App() {
  const [viewMode, setViewMode] = useState<"demo" | "admin">("demo");
  const [screen, setScreen] = useState<ScreenType>("welcome");
  const [activeThemeIndex] = useState(0);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [customColor, setCustomColor] = useState("#D9FF00");
  const [coalLevel, setCoalLevel] = useState(1);
  const [coalXp, setCoalXp] = useState(0);

  useEffect(() => {
    api.getUser()
      .then((user) => {
        setUserProfile(user);
        setCustomColor(user.customColor || "#D9FF00");
        setCoalLevel(user.coalLevel);
        setCoalXp(user.coalXp);
      })
      .catch((err) => console.warn("Failed to load user from API, using defaults:", err));
  }, []);

  const syncUserToBackend = useCallback(async (updates: { coalLevel?: number; coalXp?: number; customColor?: string }) => {
    try {
      await api.updateUser(updates);
    } catch (err) {
      console.warn("Failed to sync user to backend:", err);
    }
  }, []);

  const handleAddXp = (amount: number) => {
    setCoalXp(prevXp => {
      let newXp = prevXp + amount;
      let currentLevel = coalLevel;

      if (newXp >= 100) {
        newXp = newXp - 100;
        currentLevel += 1;
        setCoalLevel(currentLevel);
      }

      syncUserToBackend({ coalLevel: currentLevel, coalXp: newXp });
      return newXp;
    });
  };

  const handleSetCoalStats = (level: number, xp: number) => {
    setCoalLevel(level);
    setCoalXp(xp);
    syncUserToBackend({ coalLevel: level, coalXp: xp });
  };

  const handleSetCustomColor = (color: string) => {
    setCustomColor(color);
    syncUserToBackend({ customColor: color });
  };

  const handleProfileUpdate = (profile: Partial<UserProfile>) => {
    setUserProfile(prev => prev ? { ...prev, ...profile } : null);
  };

  const activeTheme = THEMES[activeThemeIndex];
  const calculatedPrimaryDark = darkenColor(customColor, 15);

  return (
    <div 
      className="min-h-screen text-[#F2F2F2] flex flex-col items-center justify-start p-4 md:p-8 font-sans relative overflow-x-hidden border border-[#1A1A1A] transition-colors duration-500"
      style={{
        backgroundColor: activeTheme.bg,
        '--color-coal-yellow': customColor,
        '--color-coal-yellow-dark': calculatedPrimaryDark,
        '--color-coal-medium': activeTheme.medium,
        '--color-coal-light': activeTheme.light,
        '--color-coal-dark': activeTheme.bg,
      } as React.CSSProperties}
    >
      <div 
        className="absolute top-0 left-0 w-96 h-96 rounded-full blur-[130px] pointer-events-none transition-all duration-700" 
        style={{ backgroundColor: `${customColor}12` }}
      />
      <div 
        className="absolute bottom-0 right-0 w-96 h-96 rounded-full blur-[130px] pointer-events-none transition-all duration-700" 
        style={{ backgroundColor: `${customColor}08` }}
      />

      <header className="w-full max-w-5xl flex flex-col sm:flex-row items-center justify-between px-6 sm:px-10 py-6 mb-10 border-b border-white/5 bg-[#0e0e0e]/40 backdrop-blur-md rounded-2xl relative z-10 select-none">
        <div className="flex items-baseline gap-3">
          <span className="text-2xl font-black tracking-tighter text-white font-display">HEIMEIQIU_STUDIO</span>
          <span className="text-[10px] uppercase tracking-[0.2em] text-coal-yellow font-semibold transition-colors duration-300">
            v1.3.0-PROD
          </span>
        </div>
        
        <div className="flex gap-4 items-center text-[11px] uppercase tracking-[0.25em] font-medium opacity-80 mt-2 sm:mt-0">
          <button
            type="button"
            onClick={() => setViewMode("demo")}
            className={`pb-1 transition-all duration-300 ${viewMode === "demo" ? "text-white border-b-2 border-coal-yellow font-bold" : "text-gray-400"}`}
          >
            小程序演示
          </button>
          <button
            type="button"
            onClick={() => setViewMode("admin")}
            className={`pb-1 transition-all duration-300 ${viewMode === "admin" ? "text-white border-b-2 border-coal-yellow font-bold" : "text-gray-400"}`}
          >
            客户管理后台
          </button>
        </div>

        <div className="hidden md:block px-5 py-2 border border-white/20 rounded-full text-[10px] uppercase tracking-widest hover:bg-white hover:text-black cursor-pointer transition-colors font-mono">
          {userProfile ? "DB Connected" : "Loading..."}
        </div>
      </header>

      <main className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-start justify-center relative z-10 flex-1">
        {viewMode === "admin" ? (
          <section className="lg:col-span-12">
            <AdminDashboard />
          </section>
        ) : (
          <>
            <section className="lg:col-span-7 flex flex-col items-center justify-center space-y-4">
              <div className="text-center space-y-1 mb-2 select-none w-full">
                <div className="flex items-center gap-2 opacity-50 justify-center">
                  <span className="text-[10px] font-mono tracking-widest">MOBILE SIMULATION INTERFACE</span>
                  <div className="w-20 h-[1px] bg-white/10"></div>
                </div>
                <p className="text-[11px] text-gray-400 font-sans tracking-wide mt-1">
                  点击底部菜单或右侧快捷键，探索多屏设计与匹配全链路
                </p>
              </div>

              <PhoneSimulator 
                currentScreen={screen} 
                setScreen={setScreen} 
                customColor={customColor}
                onChangeColor={handleSetCustomColor}
                coalLevel={coalLevel}
                coalXp={coalXp}
                onAddXp={handleAddXp}
                onSetCoalStats={handleSetCoalStats}
                userProfile={userProfile}
                onProfileUpdate={handleProfileUpdate}
              />
            </section>

            <section className="lg:col-span-5 h-full flex flex-col justify-between">
              <PlaygroundDashboard 
                currentScreen={screen} 
                setScreen={setScreen} 
                customColor={customColor}
                onChangeColor={handleSetCustomColor}
                coalLevel={coalLevel}
                coalXp={coalXp}
                onAddXp={handleAddXp}
                onSetCoalStats={handleSetCoalStats}
              />
            </section>
          </>
        )}
      </main>

      <footer className="w-full max-w-5xl mt-12 py-6 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between text-gray-500 text-[10px] gap-4 select-none relative z-10 text-center font-mono uppercase tracking-[0.2em]">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-coal-yellow shadow-[0_0_8px_var(--color-coal-yellow)]"></div>
          <span>STATUS: POSTGRESQL_READY</span>
        </div>
        <div>COORDINATES: 30.6568° N, 104.0658° E (CHENGDU)</div>
        <div>© 2026 HEIMEIQIU_STUDIO</div>
      </footer>
    </div>
  );
}
