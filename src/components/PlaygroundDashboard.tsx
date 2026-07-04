import React, { useState, useRef, useEffect } from "react";
import { 
  Sparkles, Heart, MessageCircle, RefreshCw, Send, 
  HelpCircle, Star, Sparkle, Loader2, Compass, Smile, Eye
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { ScreenType, ChatMessage, FortuneResult } from "../types";
import { COAL_BALL_IMAGES } from "../utils/assets";
import { api, ApiMatch } from "../api/client";

interface PlaygroundDashboardProps {
  currentScreen: ScreenType;
  setScreen: (screen: ScreenType) => void;
  customColor?: string;
  onChangeColor?: (color: string) => void;
  coalLevel: number;
  coalXp: number;
  onAddXp: (amount: number) => void;
  onSetCoalStats?: (level: number, xp: number) => void;
}

export default function PlaygroundDashboard({ 
  currentScreen, 
  setScreen,
  customColor = "#D9FF00",
  onChangeColor,
  coalLevel,
  coalXp,
  onAddXp,
  onSetCoalStats
}: PlaygroundDashboardProps) {
  // --- STATE ---
  // Active tab in the playground panel
  const [activeTab, setActiveTab] = useState<"treehole" | "fortune" | "suggest">("treehole");
  
  const getLevelTitle = (lvl: number) => {
    if (lvl <= 1) return "新生幼萌煤球 🌱";
    if (lvl === 2) return "蓬松好奇煤球 🐾";
    if (lvl === 3) return "暖烘烘默契煤球 🔥";
    if (lvl === 4) return "深情守护煤球 💖";
    return "心心相印大煤球王 👑";
  };

  // AI Chat State (Treehole)
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([
    { id: "1", role: "coal", content: "你好呀！我是小煤球~ 今天过得怎么样？有什么烦恼都可以倒进树洞里哦，我会默默听着的 🖤", timestamp: "刚刚" }
  ]);
  const [isChatLoading, setIsChatLoading] = useState(false);

  // Watch for external level up to add system message
  const prevLevelRef = useRef(coalLevel);
  useEffect(() => {
    if (coalLevel > prevLevelRef.current) {
      setChatHistory(prev => [...prev, {
        id: `system-lvl-${Date.now()}`,
        role: "coal",
        content: `✨ 叮咚！由于你经常和煤球倾诉，小煤球成长了！当前等级升至 Lv.${coalLevel} (${getLevelTitle(coalLevel)})！煤球对你的好感度增加了，毛发也变得更蓬松了哦！🖤`,
        timestamp: "刚刚"
      }]);
    }
    prevLevelRef.current = coalLevel;
  }, [coalLevel]);

  // Interactive Coal Ball State
  const [isPressing, setIsPressing] = useState(false);
  const [isPressCompleted, setIsPressCompleted] = useState(false);
  const [pressBubbleText, setPressBubbleText] = useState("");
  const pressTimerRef = useRef<NodeJS.Timeout | null>(null);

  // AI Fortune State
  const [selectedMood, setSelectedMood] = useState("平和");
  const [fortune, setFortune] = useState<FortuneResult | null>(null);
  const [isFortuneLoading, setIsFortuneLoading] = useState(false);

  // AI Suggestion State
  const [suggestInput, setSuggestInput] = useState("");
  const [suggestResponse, setSuggestResponse] = useState("");
  const [isSuggestLoading, setIsSuggestLoading] = useState(false);

  // Random Match Sandbox State
  const [isRandomMatching, setIsRandomMatching] = useState(false);
  const [matchedProfile, setMatchedProfile] = useState<ApiMatch | null>(null);

  // Voice lines for Long Press interactions
  const voiceLines = [
    "哎呀！被抓到啦！毛都被你摸乱了啦~ 🥰",
    "呼呼... 软乎乎的小煤球给你充充电，今天也要开心哦！🔋",
    "贴贴！最喜欢软毛被抚摸的感觉了，嘿嘿~ 🖤",
    "哎呀呀，别捏了，煤球要变成煤饼了啦！呜呜~ 😭",
    "大眼睛眨了眨，煤球觉得你超级超级可爱！抱抱！✨",
    "（抖了抖身体）给你分享一小片甜甜的心情，啾咪~ 🍭"
  ];

  // --- LONG PRESS HANDLERS ---
  const handlePressStart = () => {
    setIsPressing(true);
    setIsPressCompleted(false);
    
    // Set timer for 0.8s to trigger surprise
    pressTimerRef.current = setTimeout(() => {
      setIsPressCompleted(true);
      const line = voiceLines[Math.floor(Math.random() * voiceLines.length)];
      setPressBubbleText(line);
      // Play a little tick sound using AudioContext (optional, cute fallback)
      try {
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.type = "sine";
        osc.frequency.setValueAtTime(440, audioCtx.currentTime); // A4
        gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.1);
      } catch (e) {}
    }, 800);
  };

  const handlePressEnd = () => {
    setIsPressing(false);
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
    }
  };

  // --- API CALLS ---
  // Mood Treehole Chat submit
  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isChatLoading) return;

    const userMessage = chatInput;
    setChatInput("");
    
    // Append user msg
    const newMsg: ChatMessage = {
      id: String(Date.now()),
      role: "user",
      content: userMessage,
      timestamp: "刚刚"
    };
    setChatHistory(prev => [...prev, newMsg]);
    setIsChatLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMessage,
          level: coalLevel,
          levelTitle: getLevelTitle(coalLevel),
          history: chatHistory.map(h => ({
            role: h.role === "user" ? "user" : "model",
            content: h.content
          }))
        })
      });
      const data = await response.json();
      
      setChatHistory(prev => [...prev, {
        id: String(Date.now() + 1),
        role: "coal",
        content: data.text,
        timestamp: "刚刚"
      }]);
      
      // Add XP for chatting and growing!
      onAddXp(25);
    } catch (error) {
      console.error("Chat API error:", error);
    } finally {
      setIsChatLoading(false);
    }
  };

  // Draw Fortune Ticket
  const handleDrawFortune = async () => {
    if (isFortuneLoading) return;
    setIsFortuneLoading(true);
    setFortune(null);

    try {
      const response = await fetch("/api/fortune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mood: selectedMood })
      });
      const data = await response.json();
      setFortune(data);
    } catch (error) {
      console.error("Fortune API error:", error);
    } finally {
      setIsFortuneLoading(false);
    }
  };

  // Submit Suggestion Feedback
  const handleSuggestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suggestInput.trim() || isSuggestLoading) return;

    setIsSuggestLoading(true);
    setSuggestResponse("");

    try {
      const response = await fetch("/api/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ suggestion: suggestInput })
      });
      const data = await response.json();
      setSuggestResponse(data.text);
      setSuggestInput("");
    } catch (error) {
      console.error("Suggest API error:", error);
    } finally {
      setIsSuggestLoading(false);
    }
  };

  // Run Random Match
  const handleRandomMatch = async () => {
    if (isRandomMatching) return;
    setIsRandomMatching(true);
    setMatchedProfile(null);

    try {
      await new Promise(r => setTimeout(r, 1800));
      const match = await api.createRandomMatch();
      setMatchedProfile(match);
    } catch (err) {
      console.error("Random match failed:", err);
    } finally {
      setIsRandomMatching(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full lg:max-w-md bg-coal-medium border border-coal-light rounded-3xl p-6 shadow-xl text-left select-none">
      {/* Title block */}
      <div className="space-y-1">
        <h2 className="text-xl font-black text-white flex items-center gap-1.5 font-display">
          <Sparkle className="w-5 h-5 text-coal-yellow fill-coal-yellow animate-spin" />
          嘿煤球 · 互动舱
        </h2>
        <p className="text-xs text-gray-400">
          在这里，你可以调校煤球、测运势、畅聊情绪，完美联动左侧手机模拟器。
        </p>
      </div>

      {/* LONG PRESS Surpise Area */}
      <div className="relative p-5 rounded-2xl bg-gradient-to-b from-[#18181b] to-coal-dark border border-coal-light/60 flex flex-col items-center text-center space-y-3">
        <div className="absolute top-3 left-3 flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-coal-yellow animate-pulse" />
          <span className="text-[10px] text-coal-yellow font-bold">煤球好感度乐园</span>
        </div>

        {/* Surprise dialog bubble */}
        <div className="min-h-[46px] w-full flex items-center justify-center">
          <AnimatePresence mode="wait">
            {isPressCompleted ? (
              <motion.div 
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                className="bg-coal-yellow text-coal-dark font-extrabold text-xs px-4 py-2.5 rounded-2xl relative shadow-md"
              >
                <div className="absolute -bottom-1.5 left-1/2 transform -translate-x-1/2 w-3 h-3 bg-coal-yellow rotate-45" />
                {pressBubbleText}
              </motion.div>
            ) : (
              <p className="text-xs text-gray-400 font-medium italic animate-pulse">
                {isPressing ? "唔... 煤球正在被揉毛中..." : "长按/按住煤球有惊喜哦！👇"}
              </p>
            )}
          </AnimatePresence>
        </div>

        {/* Big Interactive Coal Ball */}
        <div 
          onMouseDown={handlePressStart}
          onMouseUp={handlePressEnd}
          onMouseLeave={handlePressEnd}
          onTouchStart={handlePressStart}
          onTouchEnd={handlePressEnd}
          className="relative w-28 h-28 cursor-pointer active:scale-95 transition-transform duration-100"
        >
          {/* Pulsing glows */}
          <div className={`absolute inset-0 rounded-full blur-xl transition-all duration-300 ${
            isPressing ? "bg-amber-500/40 scale-125" : "bg-amber-500/10 scale-100 animate-pulse"
          }`} />
          
          <motion.img 
            src={COAL_BALL_IMAGES.main} 
            alt="Big Coal Ball"
            animate={{
              scale: isPressing ? 1.15 : 1,
              rotate: isPressing ? [0, -3, 3, -3, 3, 0] : 0,
            }}
            transition={{
              rotate: { repeat: Infinity, duration: 0.5 },
              scale: { duration: 0.2 }
            }}
            className="w-full h-full object-cover rounded-full border-2 border-coal-yellow/20 relative z-10 shadow-2xl shadow-black"
            referrerPolicy="no-referrer"
          />

          {/* Sparkles particles when pressing */}
          {isPressing && (
            <div className="absolute -inset-2 z-0 pointer-events-none">
              <div className="absolute top-0 left-1/2 w-2 h-2 rounded-full bg-coal-yellow animate-ping" />
              <div className="absolute bottom-1 right-2 w-1.5 h-1.5 rounded-full bg-orange-400 animate-ping" />
              <div className="absolute top-4 left-1 w-2.5 h-2.5 rounded-full bg-yellow-300 animate-ping" />
            </div>
          )}
        </div>
      </div>

      {/* Playrooms Control Grid Header */}
      <div className="flex gap-1 bg-[#141416] p-1.5 rounded-xl border border-coal-light">
        {[
          { id: "treehole", name: "心情树洞 🌳", icon: MessageCircle },
          { id: "fortune", name: "今日运势 🔮", icon: Star },
          { id: "suggest", name: "提个建议 📝", icon: HelpCircle }
        ].map(t => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={`flex-1 flex flex-col items-center gap-1 py-2 rounded-lg text-[10px] font-extrabold transition-all ${
                activeTab === t.id
                  ? "bg-coal-yellow text-coal-dark shadow-md"
                  : "text-gray-400 hover:text-white hover:bg-coal-medium"
              }`}
            >
              <Icon className="w-4 h-4 stroke-[2]" />
              <span>{t.name}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div className="flex-1 bg-[#17171a] border border-coal-light rounded-2xl p-4 min-h-[220px] max-h-[300px] flex flex-col overflow-hidden">
        {activeTab === "treehole" && (
          <div className="flex flex-col h-full overflow-hidden text-xs">
            {/* Level & XP bar */}
            <div className="bg-coal-medium/50 border border-coal-light/60 p-2.5 rounded-xl mb-2.5 space-y-1 select-none flex-shrink-0">
              <div className="flex justify-between items-center text-[10px]">
                <span className="font-extrabold text-white flex items-center gap-1">
                  ⭐ 煤球等级: <span className="text-coal-yellow font-black">Lv.{coalLevel}</span> ({getLevelTitle(coalLevel)})
                </span>
                <span className="font-mono text-gray-400 font-bold">{coalXp}/100 XP</span>
              </div>
              <div className="w-full bg-black/40 h-1.5 rounded-full overflow-hidden border border-white/5 relative">
                <div 
                  className="bg-gradient-to-r from-amber-500 to-coal-yellow h-full transition-all duration-500 rounded-full" 
                  style={{ width: `${coalXp}%` }}
                />
              </div>
            </div>

            {/* Chat History scroll box */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1 bg-black/10 rounded-xl p-3 mb-3">
              {chatHistory.map(chat => (
                <div 
                  key={chat.id} 
                  className={`flex gap-2 max-w-[90%] ${chat.role === "user" ? "ml-auto flex-row-reverse" : ""}`}
                >
                  <div className={`p-2.5 rounded-2xl ${
                    chat.role === "user" 
                      ? "bg-coal-yellow text-coal-dark font-semibold rounded-tr-none" 
                      : "bg-coal-medium border border-coal-light text-gray-200 rounded-tl-none"
                  }`}>
                    <p className="leading-relaxed">{chat.content}</p>
                  </div>
                </div>
              ))}
              {isChatLoading && (
                <div className="flex gap-2 items-center text-gray-400 text-[10px] italic">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-coal-yellow" />
                  <span>小煤球正在挠毛思考回复中...</span>
                </div>
              )}
            </div>

            {/* Input Bar */}
            <form onSubmit={handleChatSubmit} className="flex gap-2">
              <input 
                type="text"
                placeholder="跟煤球吐槽/分享开心事吧..."
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                disabled={isChatLoading}
                className="flex-1 bg-coal-medium border border-coal-light rounded-xl px-3 py-2.5 text-white outline-none focus:border-coal-yellow/50 disabled:opacity-50 text-xs"
              />
              <button 
                type="submit"
                disabled={isChatLoading}
                className="bg-coal-yellow text-coal-dark hover:bg-coal-yellow-dark px-4 rounded-xl flex items-center justify-center disabled:opacity-50 transition-all font-bold"
              >
                <Send className="w-4 h-4 stroke-[2.5]" />
              </button>
            </form>
          </div>
        )}

        {activeTab === "fortune" && (
          <div className="flex flex-col h-full justify-between overflow-y-auto text-xs space-y-3">
            {/* Mood Picker */}
            <div className="space-y-1.5">
              <p className="text-gray-400 font-bold">你现在的真实心情是？</p>
              <div className="grid grid-cols-5 gap-1.5">
                {["平和", "疲惫", "焦虑", "期待", "快乐"].map(m => (
                  <button
                    key={m}
                    onClick={() => setSelectedMood(m)}
                    className={`py-1.5 rounded-lg font-bold text-center border text-[10px] transition-all ${
                      selectedMood === m
                        ? "bg-coal-yellow border-coal-yellow text-coal-dark"
                        : "bg-coal-medium border-coal-light/60 text-gray-400"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Output Card */}
            <div className="flex-1 min-h-[90px] bg-black/20 rounded-xl p-3 border border-coal-light/40 flex items-center justify-center">
              {isFortuneLoading ? (
                <div className="text-center space-y-1">
                  <RefreshCw className="w-6 h-6 animate-spin text-coal-yellow mx-auto" />
                  <p className="text-[10px] text-gray-400">正在疯狂抖动身体为你祈祷大吉...</p>
                </div>
              ) : fortune ? (
                <div className="w-full text-left space-y-1">
                  <div className="flex justify-between items-center border-b border-coal-light/60 pb-1 mb-1">
                    <span className="font-bold text-coal-yellow text-[11px]">{fortune.title}</span>
                    <span className="text-[10px] font-bold text-emerald-400">好运值: {fortune.luckRate}%</span>
                  </div>
                  <p className="text-[11px] text-gray-200 leading-normal font-sans">{fortune.description}</p>
                  <p className="text-[9px] text-gray-400 font-sans mt-1">💡 煤球小建议: {fortune.suggestion}</p>
                </div>
              ) : (
                <p className="text-[11px] text-gray-500 italic text-center">选择好心情后点击下方，抽出一张煤球御守卡 🔮</p>
              )}
            </div>

            <button 
              onClick={handleDrawFortune}
              disabled={isFortuneLoading}
              className="w-full bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark font-extrabold py-3 rounded-xl shadow-md transition-all text-xs disabled:opacity-50"
            >
              摇一摇运势 🔄
            </button>
          </div>
        )}

        {activeTab === "suggest" && (
          <div className="flex flex-col h-full justify-between overflow-y-auto text-xs space-y-3">
            <p className="text-gray-400 font-bold">对 “嘿煤球” App 的体验建议？</p>
            
            <form onSubmit={handleSuggestSubmit} className="space-y-3">
              <textarea
                required
                placeholder="例如: 希望能在首页添加小煤球的喂食养成游戏..."
                value={suggestInput}
                onChange={e => setSuggestInput(e.target.value)}
                style={{ resize: "none" }}
                className="w-full bg-coal-medium border border-coal-light rounded-xl px-3 py-2 text-white outline-none focus:border-coal-yellow/50 h-16 text-xs"
              />
              <button 
                type="submit"
                disabled={isSuggestLoading || !suggestInput.trim()}
                className="w-full bg-coal-yellow text-coal-dark hover:bg-coal-yellow-dark py-2 rounded-xl transition-all font-bold flex items-center justify-center gap-1 text-[11px] disabled:opacity-50"
              >
                {isSuggestLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <span>提交建议给小煤球</span>
                )}
              </button>
            </form>

            {suggestResponse && (
              <div className="p-3 bg-coal-medium rounded-xl border border-coal-light text-[11px] text-gray-200">
                <p className="font-bold text-coal-yellow mb-1">💌 煤球君的回信：</p>
                <p className="leading-relaxed">{suggestResponse}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Random Match Sandbox */}
      <div className="bg-[#141416] border border-coal-light rounded-2xl p-4 space-y-3">
        <div className="flex justify-between items-center">
          <p className="text-xs font-bold text-white flex items-center gap-1">
            <Compass className="w-4 h-4 text-coal-yellow" />
            随机匹配沙盒
          </p>
          <button
            onClick={handleRandomMatch}
            disabled={isRandomMatching}
            className="px-3 py-1.5 bg-coal-yellow text-coal-dark text-[10px] font-black rounded-lg disabled:opacity-50 flex items-center gap-1"
          >
            {isRandomMatching ? (
              <><Loader2 className="w-3 h-3 animate-spin" /> 匹配中...</>
            ) : (
              <><RefreshCw className="w-3 h-3" /> 开始匹配</>
            )}
          </button>
        </div>

        {matchedProfile && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-coal-medium border border-coal-light rounded-xl p-3 space-y-2"
          >
            <div className="flex items-center gap-2">
              <img src={matchedProfile.avatar} alt="" className="w-10 h-10 rounded-full object-cover border border-coal-yellow/30" referrerPolicy="no-referrer" />
              <div>
                <p className="text-xs font-black text-white">{matchedProfile.name}</p>
                <p className="text-[10px] text-coal-yellow font-mono">{matchedProfile.matchRate}% 契合 · {matchedProfile.mbti}</p>
              </div>
            </div>
            <p className="text-[10px] text-gray-400 leading-relaxed">{matchedProfile.bio}</p>
            <div className="flex flex-wrap gap-1">
              {matchedProfile.commonInterests.map(tag => (
                <span key={tag} className="text-[8px] font-bold text-coal-yellow bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                  #{tag}
                </span>
              ))}
            </div>
          </motion.div>
        )}
      </div>

      {/* Screen Direct Navigation Controller */}
      <div className="space-y-2">
        <p className="text-[11.5px] font-bold text-gray-300 flex items-center gap-1">
          <Smile className="w-4 h-4 text-coal-yellow" />
          设计图画面百分百跳转
        </p>
        <div className="grid grid-cols-4 gap-1">
          {[
            { id: "welcome", label: "1. 欢迎屏" },
            { id: "home", label: "2. 主页" },
            { id: "matching", label: "3. 匹配中" },
            { id: "matched", label: "4. 成功页" },
            { id: "events", label: "5. 活动页" },
            { id: "profile", label: "6. 我的" },
            { id: "quiz", label: "7. 测试中" },
            { id: "quizResult", label: "8. 测试结果" }
          ].map(scr => (
            <button
              key={scr.id}
              onClick={() => setScreen(scr.id as any)}
              className={`py-2 rounded-lg text-[10px] font-bold transition-all border ${
                currentScreen === scr.id
                  ? "bg-coal-yellow border-coal-yellow text-coal-dark shadow-sm"
                  : "bg-coal-medium border-coal-light text-gray-400 hover:text-white"
              }`}
            >
              {scr.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
