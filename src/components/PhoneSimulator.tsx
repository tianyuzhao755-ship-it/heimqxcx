import React, { useState, useEffect, useRef } from "react";
import { 
  Calendar, User, Heart, MessageCircle, MapPin, 
  ChevronRight, Plus, ArrowLeft, Send, Sparkles, 
  Info, Edit3, Check, X, Bookmark, Share2, Award, Sparkle,
  Star, HelpCircle, Loader2, RefreshCw
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { ScreenType, EventItem, MatchProfile, ChatMessage, FortuneResult } from "../types";
import { COAL_BALL_IMAGES, EVENT_IMAGES, DEFAULT_AVATARS } from "../utils/assets";
import { api, ApiMatch, UserProfile } from "../api/client";

const COAL_POSITIVE_QUOTES = [
  "真正的共鸣，是即使彼此沉默，也能在安静的空气中听懂对方灵魂的呼吸。慢慢相遇，慢慢相知。",
  "世界上有八十亿人，我们终其一生，不过是在寻找那个能听懂自己沉默、接住奇奇怪怪想法的另外百分之一。",
  "社交并不是为了展示一个无懈可击的完美人设，而是为了在彼此面前，能够坦然且温柔地卸下所有的防备与伪装。",
  "别急着定义每一段关系。最美好的默契，往往像炉火上的温水，在时间的静静沉淀中才会慢慢沸腾起来。",
  "我们都是在浩瀚宇宙中迷航的小行星，那些不经意间在雷达里的频率交错，就是专属于彼此最美丽的星际碰撞。",
  "不用强求让每个人都喜欢你。这世间，一万句流于表面的敷衍赞美，也抵不过一次真诚、专注且热烈的倾听。",
  "在轻松、真诚的安全感里，你只需要松开紧绷的肩膀，做回最本真、最舒适的自己，那便是你最迷人的磁场。",
  "去认识那些能接住你天马行空想法的人吧。因为，你的独特本身就是一件极具生命力、最值得被好好珍惜的礼物。",
  "最温暖的连接，是即使外界再喧嚣刺耳，当我们在嘿煤球雷达里相遇，也能寻到一处最静谧安详的角落安放灵魂。"
];

interface PhoneSimulatorProps {
  currentScreen: ScreenType;
  setScreen: (screen: ScreenType) => void;
  onMatchedCallback?: () => void;
  onOpenChatWithFriend?: (friendName: string) => void;
  customColor?: string;
  onChangeColor?: (color: string) => void;
  coalLevel: number;
  coalXp: number;
  onAddXp: (amount: number) => void;
  onSetCoalStats?: (level: number, xp: number) => void;
  userProfile?: UserProfile | null;
  onProfileUpdate?: (profile: Partial<UserProfile>) => void;
}

export default function PhoneSimulator({ 
  currentScreen, 
  setScreen, 
  onMatchedCallback,
  onOpenChatWithFriend,
  customColor = "#D9FF00",
  onChangeColor,
  coalLevel,
  coalXp,
  onAddXp,
  onSetCoalStats,
  userProfile,
  onProfileUpdate
}: PhoneSimulatorProps) {
  // --- STATE ---
  const [time, setTime] = useState("");
  const [matchingProgress, setMatchingProgress] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState<"全部" | "户外" | "桌游" | "音乐" | "展览">("全部");
  const [quizStep, setQuizStep] = useState(1);
  const [quizAnswers, setQuizAnswers] = useState<number[]>([]);
  const [joinedEvents, setJoinedEvents] = useState<string[]>([]);

  const [events, setEvents] = useState<EventItem[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [tuesdayMatch, setTuesdayMatch] = useState<ApiMatch | null>(null);
  const [userStats, setUserStats] = useState({ eventsJoined: 0, peopleMet: 0, matchesSuccess: 0 });

  // Modal / Interaction states
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedEventDetails, setSelectedEventDetails] = useState<EventItem | null>(null);
  
  // Create Event Form state
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<"户外" | "桌游" | "音乐" | "展览">("户外");
  const [newDate, setNewDate] = useState("06.28 周日 15:00");
  const [newLocation, setNewLocation] = useState("玉林路小酒馆");
  const [newMaxCount, setNewMaxCount] = useState(10);

  // Profile Edit state
  const [profileName, setProfileName] = useState("嘿煤球君");
  const [profileCity, setProfileCity] = useState("成都");
  const [profileMbti, setProfileMbti] = useState("INFJ");
  const [profileBio, setProfileBio] = useState("慢热但真诚，喜欢线下认识新朋友 🖤");
  const [profileAgeGroup, setProfileAgeGroup] = useState("95后");
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Private Chats state (with Matched Friend)
  const [friendChatOpen, setFriendChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [inputChatText, setInputChatText] = useState("");
  const [isSendingChat, setIsSendingChat] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [feedMessage, setFeedMessage] = useState("");
  const [feedResponse, setFeedResponse] = useState("");
  const [isFeeding, setIsFeeding] = useState(false);

  // Long press for central Coal Ball and Cabin states
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [showLongPressHint, setShowLongPressHint] = useState(true);

  // Positive quotes rotation state
  const [quoteIndex, setQuoteIndex] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setQuoteIndex(prev => (prev + 1) % COAL_POSITIVE_QUOTES.length);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  // Cabin specific states
  const [cabinTab, setCabinTab] = useState<"treehole" | "fortune" | "suggest" | "feed">("treehole");
  const [cabinChatInput, setCabinChatInput] = useState("");
  const [cabinChatHistory, setCabinChatHistory] = useState<ChatMessage[]>([
    { id: "1", role: "coal", content: "你好呀！我是小煤球~ 今天过得怎么样？有什么开心的事或烦恼都可以和我聊聊，我的AI脑袋能听到你每一个温柔的频率哦 🖤", timestamp: "刚刚" }
  ]);
  const cabinChatEndRef = useRef<HTMLDivElement>(null);
  const [isCabinChatLoading, setIsCabinChatLoading] = useState(false);

  // Cabin long-press interactive states (identical logic to PlaygroundDashboard.tsx!)
  const cabinPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [isCabinPressing, setIsCabinPressing] = useState(false);
  const [isCabinPressCompleted, setIsCabinPressCompleted] = useState(false);
  const [cabinPressBubbleText, setCabinPressBubbleText] = useState("");

  const handleCabinPressStart = () => {
    setIsCabinPressing(true);
    setIsCabinPressCompleted(false);

    cabinPressTimerRef.current = setTimeout(() => {
      setIsCabinPressCompleted(true);
      const sweetQuotes = [
        "哎呀！被抓到啦！毛都被你摸乱了啦~ 🥰",
        "呼呼... 软乎乎的小煤球给你充充电，今天也要开心哦！🔋",
        "贴贴！最喜欢软毛被抚摸的感觉了，嘿嘿~ 🖤",
        "哎呀呀，别捏了，煤球要变成煤饼了啦！呜呜~ 😭",
        "大眼睛眨了眨，煤球觉得你超级超级可爱！抱抱！✨",
        "（抖了抖身体）给你分享一小片甜甜的心情，啾咪~ 🍭",
        "（小煤球舒服地打了个滚）你的手心好温暖呀，我的小耳朵都发红了 🥕",
        "嘀——接收到你专属的心电信号！能量充满，今天也要元气满满哦 ✨",
        "（靠在你的指尖上蹭了蹭）被你温柔地按住，感觉整颗煤球都被冬日暖阳融化了 ☀️",
        "噗扭~ 捕捉到一束温柔的频率！所有的不开心，都会在这一刻被嘿煤球净化掉哦 🚀"
      ];
      const line = sweetQuotes[Math.floor(Math.random() * sweetQuotes.length)];
      setCabinPressBubbleText(line);

      // Award XP!
      onAddXp(15);

      // Play cute sound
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

  const handleCabinPressEnd = () => {
    setIsCabinPressing(false);
    if (cabinPressTimerRef.current) {
      clearTimeout(cabinPressTimerRef.current);
    }
  };

  // Auto-scroll cabin chat
  useEffect(() => {
    if (cabinTab === "treehole" && cabinChatEndRef.current) {
      setTimeout(() => {
        cabinChatEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 100);
    }
  }, [cabinChatHistory, isCabinChatLoading, cabinTab]);
  const [cabinSelectedMood, setCabinSelectedMood] = useState("平和");
  const [cabinFortune, setCabinFortune] = useState<FortuneResult | null>(null);
  const [isCabinFortuneLoading, setIsCabinFortuneLoading] = useState(false);
  const [cabinSuggestInput, setCabinSuggestInput] = useState("");
  const [cabinSuggestResponse, setCabinSuggestResponse] = useState("");
  const [isCabinSuggestLoading, setIsCabinSuggestLoading] = useState(false);

  // Alias growth values to shared props (synced with PlaygroundDashboard!)
  const cabinLevel = coalLevel;
  const cabinXp = coalXp;
  const addCabinXp = onAddXp;

  const getCabinLevelTitle = (lvl: number) => {
    if (lvl <= 1) return "新生幼萌煤球 🌱";
    if (lvl === 2) return "蓬松好奇煤球 🐾";
    if (lvl === 3) return "暖烘烘默契煤球 🔥";
    if (lvl === 4) return "深情守护煤球 💖";
    return "心心相印大煤球王 👑";
  };

  // Watch for level up to append sweet system messages to cabinChatHistory
  const prevCabinLevelRef = useRef(coalLevel);
  useEffect(() => {
    if (coalLevel > prevCabinLevelRef.current) {
      setCabinChatHistory(prev => [...prev, {
        id: `cabin-system-lvl-${Date.now()}`,
        role: "coal",
        content: `✨ 叮咚！小煤球升级了！当前升至 Lv.${coalLevel} (${getCabinLevelTitle(coalLevel)})！好感度提升，快来继续和煤球聊天吧！🖤`,
        timestamp: "刚刚"
      }]);
    }
    prevCabinLevelRef.current = coalLevel;
  }, [coalLevel]);

  // Load data from PostgreSQL backend
  const loadEvents = async () => {
    try {
      const data = await api.getEvents();
      setEvents(data);
      setJoinedEvents(data.filter(e => e.joined).map(e => e.id));
    } catch (err) {
      console.warn("Failed to load events:", err);
    } finally {
      setEventsLoading(false);
    }
  };

  const loadTuesdayMatch = async () => {
    try {
      const match = await api.getTuesdayMatch();
      setTuesdayMatch(match);
    } catch (err) {
      console.warn("Failed to load tuesday match:", err);
    }
  };

  useEffect(() => {
    loadEvents();
    loadTuesdayMatch();
  }, []);

  useEffect(() => {
    if (userProfile) {
      setProfileName(userProfile.name);
      setProfileCity(userProfile.city);
      setProfileMbti(userProfile.mbti);
      setProfileBio(userProfile.bio);
      setProfileAgeGroup(userProfile.ageGroup);
      setUserStats(userProfile.stats);
    }
  }, [userProfile]);

  const tuesdayMatchStatus = tuesdayMatch?.status || "pending";
  const matchPartnerName = tuesdayMatch?.name || "微风不燥";
  const matchPartnerRate = tuesdayMatch?.matchRate || 92;
  const matchPartnerBio = tuesdayMatch?.bio || "慢热但真诚，喜欢静静地玩本，露营听爵士。周末喜欢到户外放空 🏕️";
  const matchPartnerMbti = tuesdayMatch?.mbti || "ENFP";
  const matchPartnerInterests = tuesdayMatch?.commonInterests || ["户外活动", "音乐", "桌游"];
  const matchPartnerAvatar = tuesdayMatch?.avatar || DEFAULT_AVATARS[1];

  const openFriendChat = async () => {
    if (!tuesdayMatch) return;
    setFriendChatOpen(true);
    try {
      const messages = await api.getFriendMessages(tuesdayMatch.id);
      setChatMessages(messages);
    } catch (err) {
      console.warn("Failed to load chat messages:", err);
    }
  };

  // Update live clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      let hours = now.getHours().toString().padStart(2, "0");
      let minutes = now.getMinutes().toString().padStart(2, "0");
      setTime(`${hours}:${minutes}`);
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Matching sequence animation logic
  useEffect(() => {
    if (currentScreen === "matching") {
      setMatchingProgress(0);
      const interval = setInterval(() => {
        setMatchingProgress(prev => {
          if (prev >= 100) {
            clearInterval(interval);
            setTimeout(async () => {
              try {
                const match = await api.createTuesdayMatch();
                setTuesdayMatch(match);
                setScreen("matched");
                if (onMatchedCallback) onMatchedCallback();
              } catch (err) {
                console.error("Failed to create match:", err);
                setScreen("matched");
              }
            }, 800);
            return 100;
          }
          const increment = Math.floor(Math.random() * 8) + 6;
          return Math.min(prev + increment, 100);
        });
      }, 350);
      return () => clearInterval(interval);
    }
  }, [currentScreen, setScreen, onMatchedCallback]);

  // Scroll to bottom in private chat
  useEffect(() => {
    if (friendChatOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, friendChatOpen]);

  // Handle Event Creation
  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    try {
      const newEvent = await api.createEvent({
        title: newTitle,
        category: newCategory,
        date: newDate,
        location: newLocation,
        maxCount: newMaxCount,
      });
      setEvents([newEvent, ...events]);
      setJoinedEvents([...joinedEvents, newEvent.id]);
      setIsCreateModalOpen(false);
      setNewTitle("");
      setNewMaxCount(10);
      loadEvents();
    } catch (err) {
      console.error("Failed to create event:", err);
    }
  };

  // Toggle Join Event
  const toggleJoinEvent = async (eventId: string) => {
    try {
      if (joinedEvents.includes(eventId)) {
        const updated = await api.leaveEvent(eventId);
        setJoinedEvents(joinedEvents.filter(id => id !== eventId));
        setEvents(events.map(ev => ev.id === eventId ? updated : ev));
      } else {
        const updated = await api.joinEvent(eventId);
        setJoinedEvents([...joinedEvents, eventId]);
        setEvents(events.map(ev => ev.id === eventId ? updated : ev));
      }
      const user = await api.getUser();
      setUserStats(user.stats);
      onProfileUpdate?.({ stats: user.stats });
    } catch (err) {
      console.error("Failed to toggle event join:", err);
    }
  };

  const handleSaveProfile = async () => {
    setIsSavingProfile(true);
    try {
      const updated = await api.updateUser({
        name: profileName,
        city: profileCity,
        mbti: profileMbti,
        bio: profileBio,
        ageGroup: profileAgeGroup,
      });
      onProfileUpdate?.(updated);
      setIsEditingProfile(false);
    } catch (err) {
      console.error("Failed to save profile:", err);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleUpdateMatchStatus = async (status: "accepted" | "rejected") => {
    if (!tuesdayMatch) return;
    try {
      const updated = await api.updateMatchStatus(tuesdayMatch.id, status);
      setTuesdayMatch(updated);
      const user = await api.getUser();
      setUserStats(user.stats);
      onProfileUpdate?.({ stats: user.stats });
    } catch (err) {
      console.error("Failed to update match status:", err);
    }
  };

  // Chat message sending to Matched Friend
  const handleSendFriendMessage = async () => {
    if (!inputChatText.trim() || !tuesdayMatch || isSendingChat) return;
    setIsSendingChat(true);
    try {
      const { userMessage, friendMessage } = await api.sendFriendMessage(tuesdayMatch.id, inputChatText);
      setChatMessages(prev => [...prev, userMessage, friendMessage]);
      setInputChatText("");
    } catch (err) {
      console.error("Failed to send message:", err);
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleFeedCoalBall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedMessage.trim() || isFeeding) return;
    setIsFeeding(true);
    try {
      const result = await api.feedCoalBall(feedMessage);
      setFeedResponse(result.text);
      setFeedMessage("");
      if (onSetCoalStats) {
        onSetCoalStats(result.coalLevel, result.coalXp);
      } else {
        onAddXp(result.xpGained);
      }
    } catch (err) {
      console.error("Failed to feed coal ball:", err);
    } finally {
      setIsFeeding(false);
    }
  };

  // Filter events based on selected filter tab
  const filteredEvents = selectedCategory === "全部" 
    ? events 
    : events.filter(e => e.category === selectedCategory);

  // --- CABIN API IMPLEMENTATIONS ---
  const handleCabinChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cabinChatInput.trim() || isCabinChatLoading) return;

    const userMessage = cabinChatInput;
    setCabinChatInput("");
    
    const newMsg: ChatMessage = {
      id: String(Date.now()),
      role: "user",
      content: userMessage,
      timestamp: "刚刚"
    };
    setCabinChatHistory(prev => [...prev, newMsg]);
    setIsCabinChatLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMessage,
          level: cabinLevel,
          levelTitle: getCabinLevelTitle(cabinLevel),
          history: cabinChatHistory.map(h => ({
            role: h.role === "user" ? "user" : "model",
            content: h.content
          }))
        })
      });
      const data = await response.json();
      
      setCabinChatHistory(prev => [...prev, {
        id: String(Date.now() + 1),
        role: "coal",
        content: data.text,
        timestamp: "刚刚"
      }]);
      addCabinXp(25);
    } catch (error) {
      console.error("Cabin chat error:", error);
    } finally {
      setIsCabinChatLoading(false);
    }
  };

  const handleCabinDrawFortune = async () => {
    if (isCabinFortuneLoading) return;
    setIsCabinFortuneLoading(true);
    setCabinFortune(null);

    try {
      const response = await fetch("/api/fortune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mood: cabinSelectedMood })
      });
      const data = await response.json();
      setCabinFortune(data);
    } catch (error) {
      console.error("Cabin fortune error:", error);
    } finally {
      setIsCabinFortuneLoading(false);
    }
  };

  const handleCabinSuggestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cabinSuggestInput.trim() || isCabinSuggestLoading) return;

    setIsCabinSuggestLoading(true);
    setCabinSuggestResponse("");

    try {
      const response = await fetch("/api/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ suggestion: cabinSuggestInput })
      });
      const data = await response.json();
      setCabinSuggestResponse(data.text);
      setCabinSuggestInput("");
    } catch (error) {
      console.error("Cabin suggest error:", error);
    } finally {
      setIsCabinSuggestLoading(false);
    }
  };

  // Personality Quiz questions (4 key sample screens from the image)
  const quizQuestions = [
    {
      q: "和陌生人参加活动时，你更倾向于？",
      options: [
        { text: "主动打招呼，融入氛围 ☀️", value: 1 },
        { text: "先观察再说，比较慢热 🍃", value: 2 }
      ],
      progress: `1/${4}`
    },
    {
      q: "面对感兴趣的新活动，你会？",
      options: [
        { text: "拉上熟悉的朋友一起去 👫", value: 1 },
        { text: "自己一个人去探险，期待偶遇 🧭", value: 2 }
      ],
      progress: `2/${4}`
    },
    {
      q: "当你觉得有些社交疲惫时，你希望？",
      options: [
        { text: "静静待着，小煤球默默贴贴 🖤", value: 1 },
        { text: "找个树洞，把心里话全部倾诉出来 🌪️", value: 2 }
      ],
      progress: `3/${4}`
    },
    {
      q: "最后一个问题啦~ 你喜欢怎样的社交氛围？",
      options: [
        { text: "热闹活跃，充满欢笑与互动 🎉", value: 1 },
        { text: "轻松舒服，安安静静自在聊天 🍵", value: 2 }
      ],
      progress: `4/${4}`
    }
  ];

  const handleSelectQuizOption = (val: number) => {
    const updatedAnswers = [...quizAnswers, val];
    setQuizAnswers(updatedAnswers);
    
    if (quizStep < quizQuestions.length) {
      setQuizStep(quizStep + 1);
    } else {
      // Calculate results and transition
      setScreen("quizResult");
    }
  };

  const handleResetQuiz = () => {
    setQuizStep(1);
    setQuizAnswers([]);
    setScreen("quiz");
  };

  // --- RENDERS FOR INDIVIDUAL SCREENS ---
  const renderScreenContent = () => {
    switch (currentScreen) {
      case "welcome":
        return (
          <div className="flex flex-col items-center justify-between h-full pt-10 pb-12 px-5 text-center select-none bg-gradient-to-b from-coal-dark to-[#09090b] overflow-y-auto">
            <div className="space-y-2">
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-mono font-medium tracking-wide bg-amber-500/10 text-coal-yellow border border-amber-500/20">
                Hey! New Social Vibe
              </div>
              <h1 className="text-3xl font-black tracking-tight text-coal-yellow font-display flex flex-col">
                <span>嘿煤球</span>
                <span className="text-xs font-sans font-medium text-gray-400 tracking-wider">轻社交 · 真实连接</span>
              </h1>
            </div>

            <div className="relative w-full max-w-[150px] aspect-square my-6 group cursor-pointer">
              {/* Soft glow circle backing */}
              <div 
                className="absolute inset-0 rounded-full blur-2xl opacity-80 group-hover:opacity-100 transition-opacity duration-500 animate-pulse"
                style={{ backgroundColor: `${customColor}30` }}
              />
              <img 
                src={COAL_BALL_IMAGES.main} 
                alt="嘿煤球" 
                className="w-full h-full object-cover rounded-full border-2 border-coal-yellow/30 relative z-10 shadow-2xl shadow-black/80 transform group-hover:scale-105 transition-transform duration-300"
                referrerPolicy="no-referrer"
              />
              <div className="absolute -top-3 -right-3 bg-coal-yellow text-coal-dark font-black font-display px-2 py-0.5 rounded-full text-[9px] shadow-lg transform rotate-12 animate-bounce">
                Hey! 👋
              </div>
            </div>

            <div className="w-full space-y-6">
              <div className="py-2 select-none">
                <p className="font-handwriting text-[#D9FF00] text-2xl tracking-wide leading-relaxed text-center drop-shadow-[0_2px_10px_rgba(217,255,0,0.15)]">
                  嘿~一起去认识有趣的人吧！
                </p>
              </div>

              <button 
                id="btn-enter-app"
                onClick={() => setScreen("home")}
                className="w-full bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark font-extrabold py-3.5 px-4 rounded-xl shadow-lg transition-all duration-300 flex items-center justify-center gap-1.5 active:scale-98 text-xs"
              >
                <span>立即进入</span>
                <ChevronRight className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </div>
        );

      case "home":
        return (
          <div className="flex flex-col h-full bg-coal-dark select-none overflow-hidden justify-between">
            {/* Header */}
            <div className="p-4 pb-2.5 flex justify-between items-center border-b border-coal-light bg-[#0f0f11] flex-shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full overflow-hidden border border-coal-yellow/40">
                  <img src={COAL_BALL_IMAGES.main} alt="Coal Ball" className="w-full h-full object-cover" />
                </div>
                <span className="font-bold tracking-wide text-coal-yellow font-display text-sm">嘿煤球</span>
              </div>
              <button 
                onClick={() => {
                  setScreen("profile");
                }}
                className="w-8 h-8 flex items-center justify-center rounded-xl bg-coal-medium hover:bg-coal-light text-gray-300 transition-colors"
              >
                <User className="w-4 h-4 text-coal-yellow" />
              </button>
            </div>

            {/* Main content - perfectly sized for single page, no scroll */}
            <div className="flex-1 p-4.5 flex flex-col justify-between overflow-hidden">
              <div className="pt-1.5 pb-1">
                <h2 className="text-[21px] font-black tracking-tight text-white font-display leading-tight">
                  今天想认识谁呢？
                </h2>
              </div>

              {/* Character Banner Area */}
              <div className="relative w-full aspect-[1.15] bg-gradient-to-b from-[#18181b] to-[#0a0a0c] rounded-2xl overflow-hidden border border-coal-light shadow-inner flex flex-col items-center justify-center p-4 my-1 flex-shrink-0">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(251,191,36,0.15)_0%,transparent_70%)]" />
                
                {/* Optimized, premium speech bubble with subtle glow and elegant typography */}
                <div 
                  onClick={() => {
                    setQuoteIndex(prev => (prev + 1) % COAL_POSITIVE_QUOTES.length);
                  }}
                  className="relative bg-[#1d1d22]/95 border-2 border-coal-yellow/30 text-xs text-gray-200 px-4 py-2.5 rounded-xl max-w-[260px] mx-auto shadow-[0_10px_25px_rgba(0,0,0,0.5),0_0_15px_rgba(217,255,0,0.08)] z-20 text-center leading-relaxed select-none mb-3 cursor-pointer transition-all duration-300 hover:border-coal-yellow/50 hover:scale-[1.02] active:scale-98"
                >
                  <div className="absolute -bottom-2 left-1/2 transform -translate-x-1/2 w-3 h-3 bg-[#1d1d22] border-r-2 border-b-2 border-coal-yellow/30 rotate-45" />
                  <div className="flex items-center justify-center gap-1 mb-1 text-[8px] font-black tracking-widest text-coal-yellow uppercase font-mono">
                    <span className="w-1.5 h-1.5 rounded-full bg-coal-yellow animate-ping" />
                    <span>Coal Ball's Whisper</span>
                  </div>
                  <p className="font-medium text-[10.5px] text-gray-100 tracking-wide leading-relaxed">
                    “{COAL_POSITIVE_QUOTES[quoteIndex]}”
                  </p>
                </div>
 
                {/* Animated, enlarged, glowing IP Coal Ball with click-to-change feature */}
                <div className="text-center z-10 flex flex-col items-center justify-center pb-1">
                  <motion.div 
                    animate={{ y: [0, -6, 0] }}
                    transition={{ repeat: Infinity, duration: 3.5, ease: "easeInOut" }}
                    onClick={() => {
                      setQuoteIndex(prev => (prev + 1) % COAL_POSITIVE_QUOTES.length);
                    }}
                    className="w-32 h-32 mx-auto rounded-full overflow-hidden border-2 border-coal-yellow/30 hover:border-coal-yellow shadow-[0_0_35px_rgba(251,191,36,0.25)] hover:shadow-[0_0_45px_rgba(251,191,36,0.4)] relative cursor-pointer active:scale-95 transition-all duration-300"
                  >
                    <img 
                      src={COAL_BALL_IMAGES.main} 
                      alt="Home Coal Ball" 
                      className="w-full h-full object-cover select-none pointer-events-none" 
                    />
                  </motion.div>
                </div>
              </div>

              {/* Actions List */}
              <div className="space-y-3 pb-1 flex-shrink-0">
                {/* Tuesday Match Card */}
                <button 
                  id="card-match-tuesday"
                  onClick={() => setScreen("matching")}
                  className="w-full text-left bg-gradient-to-r from-coal-medium to-coal-light border border-coal-light hover:border-coal-yellow/50 p-4 rounded-xl transition-all duration-300 flex items-center justify-between group shadow-lg active:scale-99"
                >
                  <div className="space-y-0.5">
                    <span className="text-[9px] font-bold text-coal-yellow tracking-wider font-mono">WEEKLY RADAR</span>
                    <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                      周二匹配
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                    </h3>
                    <p className="text-[10px] text-gray-400">寻找深度契合、灵魂同频的有缘伙伴</p>
                  </div>
                  <div className="w-8 h-8 rounded-full bg-coal-yellow text-coal-dark flex items-center justify-center group-hover:scale-110 transition-transform shadow-lg flex-shrink-0">
                    <Heart className="w-4 h-4 fill-coal-dark stroke-[2.5]" />
                  </div>
                </button>

                {/* Discover Events Card */}
                <button 
                  id="card-discover-events"
                  onClick={() => setScreen("events")}
                  className="w-full text-left bg-gradient-to-r from-coal-medium to-coal-light border border-coal-light hover:border-coal-yellow/50 p-4 rounded-xl transition-all duration-300 flex items-center justify-between group shadow-lg active:scale-99"
                >
                  <div className="space-y-0.5">
                    <span className="text-[9px] font-bold text-blue-400 tracking-wider font-mono">CITY LIFE</span>
                    <h3 className="text-sm font-bold text-white">发现活动</h3>
                    <p className="text-[10px] text-gray-400">看看周末有哪些温情治愈的同城聚会</p>
                  </div>
                  <div className="w-8 h-8 rounded-full bg-coal-light text-gray-300 flex items-center justify-center group-hover:bg-coal-yellow group-hover:text-coal-dark group-hover:scale-110 transition-all shadow-lg flex-shrink-0">
                    <Calendar className="w-4 h-4 group-hover:stroke-[2.5]" />
                  </div>
                </button>
              </div>
            </div>
          </div>
        );

      case "matching":
        return (
          <div className="flex flex-col justify-between h-full p-8 pb-12 select-none bg-[#09090b] text-center">
            {/* Header */}
            <div className="space-y-1 pt-6">
              <h2 className="text-xl font-bold text-coal-yellow font-display">周二匹配</h2>
              <p className="text-xs text-gray-400">每周二晚 20:00, 系统为你匹配有趣的人</p>
            </div>

            {/* Matching Loader Graphic */}
            <div className="relative w-full aspect-square flex items-center justify-center">
              {/* Rotating outer rings */}
              <div className="absolute w-[220px] h-[220px] border border-dashed border-coal-yellow/20 rounded-full animate-[spin_40s_linear_infinite]" />
              <div className="absolute w-[180px] h-[180px] border border-dashed border-coal-yellow/40 rounded-full animate-[spin_20s_linear_infinite_reverse]" />
              
              {/* Pulsing center orbit */}
              <div className="absolute w-[140px] h-[140px] bg-coal-yellow/5 rounded-full border-2 border-coal-yellow/10 animate-pulse flex items-center justify-center">
                {/* Rotating miniature coal ball orbiting */}
                <div className="absolute -top-3 w-6 h-6 rounded-full overflow-hidden border border-coal-yellow/40 animate-bounce">
                  <img src={COAL_BALL_IMAGES.main} alt="Orbiter" className="w-full h-full object-cover" />
                </div>
              </div>

              {/* Main Matching Coal Ball character */}
              <div className="relative w-28 h-28 rounded-full overflow-hidden border-2 border-coal-yellow/40 shadow-2xl shadow-coal-yellow/10 z-10">
                <img src={COAL_BALL_IMAGES.main} alt="Matching Center" className="w-full h-full object-cover animate-pulse" />
              </div>

              {/* Percentage Badge */}
              <div className="absolute bottom-6 bg-coal-dark border border-coal-yellow/30 text-coal-yellow font-bold px-4 py-1 rounded-full text-sm font-mono shadow-xl flex items-center gap-1">
                <span>正在匹配</span>
                <span className="text-white text-base">{matchingProgress}%</span>
              </div>
            </div>

            {/* Status & Cancel buttons */}
            <div className="space-y-6">
              <div className="h-6">
                <p className="text-sm font-medium text-gray-300 animate-pulse">
                  {matchingProgress < 25 && "正在连接服务器..."}
                  {matchingProgress >= 25 && matchingProgress < 60 && "正在计算匹配兴趣标签..."}
                  {matchingProgress >= 60 && matchingProgress < 90 && "正在搜寻高契合度煤球..."}
                  {matchingProgress >= 90 && matchingProgress < 100 && "匹配完成！正在加载信息..."}
                  {matchingProgress === 100 && "匹配成功！🎉"}
                </p>
              </div>

              <div className="space-y-3">
                <button 
                  onClick={() => setScreen("home")}
                  className="w-full max-w-xs mx-auto border border-coal-light hover:border-red-500/40 hover:text-red-400 py-3 rounded-xl text-xs text-gray-400 font-medium transition-colors"
                >
                  取消匹配
                </button>
                <p className="text-[10px] text-gray-500">
                  小贴士：完善“我的”人格测试可提高同频匹配成功率哦~
                </p>
              </div>
            </div>
          </div>
        );

      case "matched":
        return (
          <div className="flex flex-col justify-between h-full p-6 pb-8 select-none bg-gradient-to-b from-[#0e0e11] to-[#09090b] text-center overflow-y-auto">
            {/* Header */}
            <div className="space-y-2 pt-6">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-coal-yellow text-[11px] font-bold border border-amber-500/20">
                <Sparkles className="w-3.5 h-3.5" /> MATCH SUCCESS
              </div>
              <h2 className="text-3xl font-black text-coal-yellow font-display animate-bounce">匹配成功!</h2>
              <p className="text-xs text-gray-300">你和 <span className="font-bold text-white">"{matchPartnerName}"</span> 互相有好感 🖤</p>
            </div>

            {/* Two Coal Balls Graphic */}
            <div className="my-2 relative w-full aspect-[4/3] flex items-center justify-center">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(251,191,36,0.12)_0%,transparent_70%)]" />
              <div className="relative w-40 aspect-square rounded-full overflow-hidden border-2 border-coal-yellow/30 shadow-2xl z-10 shadow-black">
                <img src={COAL_BALL_IMAGES.matched} alt="Matched Couple" className="w-full h-full object-cover" />
              </div>
            </div>

            {/* Acceptance / Rejection Status Block */}
            <div className="space-y-4">
              {tuesdayMatchStatus === "pending" ? (
                <>
                  <div className="relative bg-[#1c1c1e] border border-coal-light text-xs text-gray-300 p-4 rounded-2xl max-w-xs mx-auto shadow-xl">
                    <div className="absolute -top-2 left-1/2 transform -translate-x-1/2 w-4 h-4 bg-[#1c1c1e] border-t border-l border-coal-light rotate-45" />
                    <p className="font-semibold text-coal-yellow mb-1">💡 契合属性提示：</p>
                    <p>“你们都对 {matchPartnerInterests.slice(0, 3).map((tag, i) => (
                      <span key={tag}> {i > 0 && "、"}<span className="font-bold text-white">'{tag}'</span></span>
                    ))} 极度同频 🎙️”</p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 max-w-xs mx-auto pt-2">
                    <button 
                      onClick={() => handleUpdateMatchStatus("accepted")}
                      className="bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark font-black py-3.5 rounded-xl shadow-lg transition-all active:scale-95 text-xs cursor-pointer"
                    >
                      同意结识 🤝
                    </button>
                    <button 
                      onClick={() => handleUpdateMatchStatus("rejected")}
                      className="bg-coal-medium hover:bg-coal-light text-gray-300 border border-coal-light font-bold py-3.5 rounded-xl transition-all active:scale-95 text-xs cursor-pointer"
                    >
                      婉拒放手 👋
                    </button>
                  </div>
                </>
              ) : tuesdayMatchStatus === "accepted" ? (
                <div className="bg-[#121215] border border-emerald-500/20 p-4 rounded-2xl max-w-xs mx-auto space-y-3 animate-fade-in">
                  <p className="text-xs text-emerald-400 font-bold flex items-center justify-center gap-1">
                    <span>🤝</span> 已同意结识对方！
                  </p>
                  <p className="text-[10px] text-gray-300 leading-normal">
                    你已经确认了与 <span className="text-white font-bold">{matchPartnerName}</span> 的缘分。可以前往 「我的」-「我的匹配结果」 随时查看。
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button 
                      onClick={openFriendChat}
                      className="bg-coal-medium hover:bg-coal-light border border-coal-light text-gray-200 text-xs font-bold py-2 rounded-xl transition-all"
                    >
                      开始聊天 💬
                    </button>
                    <button 
                      onClick={() => setScreen("home")}
                      className="bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark text-xs font-black py-2 rounded-xl transition-all"
                    >
                      返回首页
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-[#121215] border border-coal-light p-4 rounded-2xl max-w-xs mx-auto space-y-3 animate-fade-in">
                  <p className="text-xs text-gray-400 font-bold flex items-center justify-center gap-1">
                    <span>✨</span> 已婉拒本次匹配
                  </p>
                  <p className="text-[10px] text-gray-400 leading-normal">
                    你婉拒了本次配对。系统尊重你的选择，期待下个周二雷达再次为你寻觅同频小煤球。
                  </p>
                  <button 
                    onClick={async () => {
                      if (tuesdayMatch) {
                        await api.updateMatchStatus(tuesdayMatch.id, "pending");
                        setTuesdayMatch(null);
                      }
                      setScreen("home");
                    }}
                    className="w-full bg-coal-medium hover:bg-coal-light border border-coal-light text-gray-300 text-xs font-bold py-2 rounded-xl transition-all"
                  >
                    返回首页
                  </button>
                </div>
              )}
            </div>
          </div>
        );

      case "events":
        return (
          <div className="flex flex-col h-full bg-coal-dark">
            {/* Header */}
            <div className="p-5 border-b border-coal-light bg-[#0f0f11] flex items-center justify-between">
              <button 
                onClick={() => setScreen("home")}
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-coal-medium hover:bg-coal-light text-gray-300 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h2 className="text-base font-bold text-white font-display">发现活动</h2>
              
              {/* City selector dropdown mock */}
              <div className="px-3 py-1 rounded-full bg-coal-medium text-xs text-coal-yellow font-semibold border border-coal-light">
                成都 📍
              </div>
            </div>

            {/* Category tabs */}
            <div className="p-4 py-3 flex gap-2 overflow-x-auto scrollbar-none border-b border-coal-light/40 bg-coal-dark">
              {(["全部", "户外", "桌游", "音乐", "展览"] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setSelectedCategory(tab)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-200 ${
                    selectedCategory === tab
                      ? "bg-coal-yellow text-coal-dark font-bold shadow-md shadow-coal-yellow/10"
                      : "bg-coal-medium text-gray-400 hover:text-white border border-coal-light/50"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Events scroll feed */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-24">
              {eventsLoading ? (
                <div className="text-center py-12 text-gray-500 text-xs flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-coal-yellow" />
                  正在从数据库加载活动...
                </div>
              ) : filteredEvents.length === 0 ? (
                <div className="text-center py-12 text-gray-500 text-xs">
                  暂无此类活动，快点击下方“发起活动”创一个吧！✨
                </div>
              ) : (
                filteredEvents.map(event => (
                  <div 
                    key={event.id}
                    className="bg-coal-medium border border-coal-light rounded-2xl overflow-hidden shadow-xl hover:border-coal-yellow/40 transition-all duration-300 group cursor-pointer"
                    onClick={() => setSelectedEventDetails(event)}
                  >
                    {/* Event thumbnail */}
                    <div className="relative w-full aspect-[16/9] overflow-hidden bg-zinc-900">
                      <img 
                        src={event.image} 
                        alt={event.title} 
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                      
                      {/* Tag category */}
                      <span className="absolute top-3 left-3 bg-coal-yellow text-coal-dark font-extrabold text-[10px] px-2.5 py-1 rounded-full shadow-lg font-display">
                        {event.category}
                      </span>
                      
                      {/* Distance info */}
                      <span className="absolute top-3 right-3 bg-black/60 text-gray-300 text-[10px] px-2.5 py-1 rounded-full border border-white/15 backdrop-blur-sm">
                        {event.distance}
                      </span>

                      {/* Participant progress banner */}
                      <div className="absolute bottom-3 left-3 right-3 flex justify-between items-center text-white">
                        <div className="flex items-center gap-1.5">
                          <div className="flex -space-x-2">
                            {event.participants.map((p, i) => (
                              <div key={i} className="w-5 h-5 rounded-full border border-coal-dark bg-coal-yellow text-coal-dark text-[8px] flex items-center justify-center font-bold font-mono">
                                {p}
                              </div>
                            ))}
                          </div>
                          <span className="text-[10px] text-gray-300">已有{event.participants.length}人加入</span>
                        </div>
                        <span className="text-xs font-bold font-mono text-coal-yellow bg-black/60 px-2 py-0.5 rounded-md border border-coal-yellow/20">
                          {event.currentCount}/{event.maxCount}
                        </span>
                      </div>
                    </div>

                    {/* Event textual specs */}
                    <div className="p-4 space-y-2">
                      <h3 className="text-sm font-bold text-white group-hover:text-coal-yellow transition-colors line-clamp-1">{event.title}</h3>
                      <div className="space-y-1 text-[11px] text-gray-400">
                        <p className="flex items-center gap-1">
                          <span className="text-coal-yellow font-bold">📅</span> {event.date}
                        </p>
                        <p className="flex items-center gap-1">
                          <span className="text-coal-yellow font-bold">📍</span> {event.location}
                        </p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Floating Create Activity Button */}
            <div className="absolute bottom-4 left-0 right-0 p-4 flex justify-center z-20 pointer-events-none">
              <button 
                id="btn-create-activity"
                onClick={() => setIsCreateModalOpen(true)}
                className="bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark font-extrabold text-xs px-6 py-3.5 rounded-full shadow-xl shadow-coal-yellow/10 transition-all active:scale-95 flex items-center gap-1.5 pointer-events-auto border border-coal-yellow-dark"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>发起活动</span>
              </button>
            </div>

            {/* CREATE EVENT MODAL */}
            <AnimatePresence>
              {isCreateModalOpen && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/80 z-50 flex items-end justify-center"
                >
                  <motion.form 
                    initial={{ y: "100%" }}
                    animate={{ y: 0 }}
                    exit={{ y: "100%" }}
                    onSubmit={handleCreateEvent}
                    className="bg-coal-dark w-full rounded-t-3xl border-t border-coal-light p-6 space-y-4 max-h-[90%] overflow-y-auto text-left"
                  >
                    <div className="flex justify-between items-center">
                      <h3 className="text-lg font-bold text-white flex items-center gap-2">
                        <Sparkle className="w-5 h-5 text-coal-yellow fill-coal-yellow" />
                        发起新聚餐/派对
                      </h3>
                      <button 
                        type="button"
                        onClick={() => setIsCreateModalOpen(false)}
                        className="w-8 h-8 rounded-full bg-coal-medium hover:bg-coal-light text-gray-400 flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-3 text-xs">
                      {/* Title */}
                      <div className="space-y-1">
                        <label className="text-gray-400 font-bold">活动主题</label>
                        <input 
                          type="text"
                          required
                          placeholder="例如: 玉林路深夜酒馆私房局"
                          value={newTitle}
                          onChange={e => setNewTitle(e.target.value)}
                          className="w-full bg-coal-medium border border-coal-light rounded-xl px-3 py-2.5 text-white outline-none focus:border-coal-yellow/50"
                        />
                      </div>

                      {/* Category */}
                      <div className="space-y-1">
                        <label className="text-gray-400 font-bold">活动分类</label>
                        <div className="grid grid-cols-4 gap-2">
                          {(["户外", "桌游", "音乐", "展览"] as const).map(cat => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setNewCategory(cat)}
                              className={`py-2 rounded-lg text-[10px] font-bold text-center border transition-all ${
                                newCategory === cat
                                  ? "bg-coal-yellow border-coal-yellow text-coal-dark"
                                  : "bg-coal-medium border-coal-light/60 text-gray-400"
                              }`}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Date */}
                      <div className="space-y-1">
                        <label className="text-gray-400 font-bold">集合时间</label>
                        <input 
                          type="text"
                          required
                          placeholder="例如: 06.28 周日 15:00"
                          value={newDate}
                          onChange={e => setNewDate(e.target.value)}
                          className="w-full bg-coal-medium border border-coal-light rounded-xl px-3 py-2.5 text-white outline-none focus:border-coal-yellow/50"
                        />
                      </div>

                      {/* Location */}
                      <div className="space-y-1">
                        <label className="text-gray-400 font-bold">详细地址 / 集合点</label>
                        <input 
                          type="text"
                          required
                          placeholder="例如: 人民公园东门大红伞下"
                          value={newLocation}
                          onChange={e => setNewLocation(e.target.value)}
                          className="w-full bg-coal-medium border border-coal-light rounded-xl px-3 py-2.5 text-white outline-none focus:border-coal-yellow/50"
                        />
                      </div>

                      {/* Max Count */}
                      <div className="space-y-1">
                        <label className="text-gray-400 font-bold">招募人数限制 (目前仅限: {newMaxCount}人)</label>
                        <input 
                          type="range"
                          min="4"
                          max="30"
                          value={newMaxCount}
                          onChange={e => setNewMaxCount(parseInt(e.target.value))}
                          className="w-full accent-coal-yellow mt-1 cursor-pointer"
                        />
                      </div>
                    </div>

                    <button 
                      type="submit"
                      className="w-full bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark font-extrabold py-3.5 rounded-xl shadow-lg shadow-coal-yellow/15 active:scale-98 transition-all text-xs"
                    >
                      确认发布活动
                    </button>
                  </motion.form>
                </motion.div>
              )}
            </AnimatePresence>

            {/* EVENT DETAILS VIEW MODAL */}
            <AnimatePresence>
              {selectedEventDetails && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/80 z-50 flex items-end justify-center"
                >
                  <motion.div 
                    initial={{ y: "100%" }}
                    animate={{ y: 0 }}
                    exit={{ y: "100%" }}
                    className="bg-coal-dark w-full rounded-t-3xl border-t border-coal-light p-6 space-y-4 max-h-[85%] overflow-y-auto text-left"
                  >
                    <div className="flex justify-between items-start">
                      <span className="bg-coal-yellow text-coal-dark text-[9px] px-2 py-0.5 rounded-full font-extrabold font-display">
                        {selectedEventDetails.category}
                      </span>
                      <button 
                        onClick={() => setSelectedEventDetails(null)}
                        className="w-8 h-8 rounded-full bg-coal-medium hover:bg-coal-light text-gray-400 flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-3">
                      <div className="rounded-xl overflow-hidden aspect-[16/9]">
                        <img src={selectedEventDetails.image} alt={selectedEventDetails.title} className="w-full h-full object-cover" />
                      </div>
                      
                      <h3 className="text-lg font-bold text-white">{selectedEventDetails.title}</h3>

                      <div className="flex items-center gap-2 p-3 rounded-xl bg-coal-medium border border-coal-light/60">
                        <img src={selectedEventDetails.creator.avatar} alt="Creator" className="w-8 h-8 rounded-full object-cover" />
                        <div className="text-[11px]">
                          <p className="text-gray-400">活动发起人</p>
                          <p className="font-semibold text-white">{selectedEventDetails.creator.name}</p>
                        </div>
                      </div>

                      <div className="space-y-2 text-xs border-y border-coal-light/40 py-3">
                        <p className="text-gray-300 flex items-center gap-1.5">
                          <span className="text-coal-yellow font-bold">📅</span> 
                          <span className="font-semibold">时间:</span> {selectedEventDetails.date}
                        </p>
                        <p className="text-gray-300 flex items-center gap-1.5">
                          <span className="text-coal-yellow font-bold">📍</span> 
                          <span className="font-semibold">地点:</span> {selectedEventDetails.location}
                        </p>
                        <p className="text-gray-300 flex items-center gap-1.5">
                          <span className="text-coal-yellow font-bold">📶</span> 
                          <span className="font-semibold">距离:</span> 约距离你 {selectedEventDetails.distance}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-xs text-gray-400">已加入成员 ({selectedEventDetails.participants.length} 人):</p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedEventDetails.participants.map((p, i) => (
                            <span key={i} className="px-2.5 py-1 rounded-lg bg-coal-medium border border-coal-light text-[10px] text-gray-200 font-mono">
                              👤 {p}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <button 
                      onClick={() => {
                        toggleJoinEvent(selectedEventDetails.id);
                        setSelectedEventDetails(null);
                      }}
                      className={`w-full font-bold py-3.5 rounded-xl transition-all text-xs active:scale-98 ${
                        joinedEvents.includes(selectedEventDetails.id)
                          ? "bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20"
                          : "bg-coal-yellow text-coal-dark hover:bg-coal-yellow-dark"
                      }`}
                    >
                      {joinedEvents.includes(selectedEventDetails.id) ? "退出此活动" : "立即加入活动"}
                    </button>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );

      case "profile":
        return (
          <div className="flex flex-col h-full bg-coal-dark">
            {/* Header / Avatar info */}
            <div className="p-6 bg-gradient-to-b from-[#18181b] to-coal-dark border-b border-coal-light relative select-none">
              <div className="absolute top-4 right-4 flex gap-1">
                <button 
                  onClick={() => setIsEditingProfile(!isEditingProfile)}
                  className="w-8 h-8 rounded-lg bg-coal-medium hover:bg-coal-light flex items-center justify-center text-gray-400 hover:text-coal-yellow transition-colors"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
              </div>

              {/* Editable Profile form / View */}
              {isEditingProfile ? (
                <div className="space-y-3 pt-4 text-left text-xs">
                  <h4 className="font-bold text-coal-yellow text-sm">编辑煤球卡片</h4>
                  <div className="space-y-2">
                    <div>
                      <label className="text-gray-400">煤球昵称</label>
                      <input 
                        type="text" 
                        value={profileName} 
                        onChange={e => setProfileName(e.target.value)}
                        className="w-full bg-coal-medium border border-coal-light rounded-lg px-2 py-1.5 mt-0.5 text-white outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-gray-400">城市</label>
                        <input 
                          type="text" 
                          value={profileCity} 
                          onChange={e => setProfileCity(e.target.value)}
                          className="w-full bg-coal-medium border border-coal-light rounded-lg px-2 py-1.5 mt-0.5 text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-gray-400">MBTI 人格</label>
                        <input 
                          type="text" 
                          value={profileMbti} 
                          onChange={e => setProfileMbti(e.target.value)}
                          className="w-full bg-coal-medium border border-coal-light rounded-lg px-2 py-1.5 mt-0.5 text-white outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-gray-400">个性签名</label>
                      <textarea 
                        value={profileBio} 
                        onChange={e => setProfileBio(e.target.value)}
                        className="w-full bg-coal-medium border border-coal-light rounded-lg px-2 py-1.5 mt-0.5 text-white outline-none h-12 resize-none"
                      />
                    </div>
                    {/* Infinite Color Frequency customization */}
                    <div className="pt-2 border-t border-coal-light/60 space-y-1.5">
                      <div className="flex justify-between items-center text-[10px]">
                        <label className="text-gray-400 font-bold">气场频率 (专属变色)</label>
                        <span className="font-mono text-coal-yellow font-bold uppercase">{customColor}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input 
                          type="range"
                          min="0"
                          max="360"
                          onChange={(e) => {
                            const hue = e.target.value;
                            if (onChangeColor) onChangeColor(`hsl(${hue}, 100%, 50%)`);
                          }}
                          className="flex-1 h-1.5 rounded-lg appearance-none cursor-pointer bg-gradient-to-r from-red-500 via-yellow-500 via-green-500 via-blue-500 to-purple-500"
                        />
                        <div className="relative w-4 h-4 rounded-full overflow-hidden border border-white/20 flex-shrink-0 cursor-pointer bg-coal-yellow">
                          <input 
                            type="color"
                            value={customColor.startsWith("hsl") ? "#D9FF00" : customColor}
                            onChange={(e) => {
                              if (onChangeColor) onChangeColor(e.target.value);
                            }}
                            className="absolute inset-0 scale-150 cursor-pointer opacity-0"
                          />
                        </div>
                      </div>
                      <div className="flex justify-between items-center text-[9px] text-gray-500">
                        <span>滑动调节个性色彩气场</span>
                        <div className="flex gap-1.5">
                          {["#D9FF00", "#FF7E67", "#00F5D4", "#C77DFF"].map((preset, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => onChangeColor && onChangeColor(preset)}
                              className="w-3.5 h-3.5 rounded-full border border-white/15"
                              style={{ backgroundColor: preset }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                  <button 
                    onClick={handleSaveProfile}
                    disabled={isSavingProfile}
                    className="w-full bg-coal-yellow text-coal-dark font-bold py-2 rounded-lg text-center disabled:opacity-50"
                  >
                    {isSavingProfile ? "保存中..." : "保存资料"}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center pt-2">
                  {/* Huge Coal Ball Profile avatar image */}
                  <div className="relative w-24 h-24 rounded-full overflow-hidden border-2 border-coal-yellow/30 shadow-2xl shadow-black/80 mb-3 animate-pulse">
                    <img src={COAL_BALL_IMAGES.main} alt="Profile avatar" className="w-full h-full object-cover" />
                  </div>
                  
                  <h3 className="text-lg font-black text-white font-display flex items-center gap-1">
                    {profileName}
                    <span className="text-[10px] font-mono text-coal-yellow bg-amber-500/15 border border-amber-500/25 px-1.5 py-0.2 rounded">Lv.{coalLevel}</span>
                  </h3>
                  
                  <div className="flex items-center gap-2 mt-1.5 text-[10px] text-coal-yellow font-bold">
                    <span>{profileCity} 📍</span>
                    <span className="text-gray-600">•</span>
                    <span>{profileAgeGroup}</span>
                    <span className="text-gray-600">•</span>
                    <span className="bg-coal-yellow/15 px-2 py-0.5 rounded border border-coal-yellow/20 font-mono">{profileMbti}</span>
                  </div>

                  <p className="text-[11px] text-gray-400 text-center mt-2 px-4 max-w-xs italic line-clamp-2">
                    "{profileBio}"
                  </p>
                </div>
              )}

              {/* Stats rows */}
              <div className="grid grid-cols-3 gap-2 mt-5 text-center bg-coal-medium/50 rounded-2xl border border-coal-light/40 py-3 px-1">
                <div>
                  <p className="text-base font-black text-white font-mono">{userStats.eventsJoined}</p>
                  <p className="text-[9px] text-gray-400">参与活动</p>
                </div>
                <div className="border-x border-coal-light/60">
                  <p className="text-base font-black text-white font-mono">{userStats.peopleMet}</p>
                  <p className="text-[9px] text-gray-400">认识的人</p>
                </div>
                <div>
                  <p className="text-base font-black text-white font-mono">{userStats.matchesSuccess}</p>
                  <p className="text-[9px] text-gray-400">匹配成功</p>
                </div>
              </div>
            </div>

            {/* Profile Menus */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-24 text-xs text-left">
              {/* VIP membership strip */}
              <div className="bg-gradient-to-r from-amber-500/20 to-orange-500/10 border border-amber-500/30 rounded-xl p-3.5 flex justify-between items-center shadow-md">
                <div>
                  <p className="font-extrabold text-coal-yellow text-[11px] flex items-center gap-1">
                    👑 嘿煤球高级尊享会员
                  </p>
                  <p className="text-[9px] text-gray-400 mt-0.5">解锁无限次周二匹配和优先加入活动权益</p>
                </div>
                <span 
                  onClick={() => alert("嘿煤球高级会员功能即将上线，敬请期待！👑")}
                  className="bg-coal-yellow text-coal-dark font-extrabold text-[9px] px-2 py-1 rounded-md shadow-sm cursor-pointer"
                >
                  去看看
                </span>
              </div>

              {/* Direct Color Picker / Slider in profile view */}
              <div className="bg-[#17171a] border border-coal-light rounded-2xl p-4 space-y-3 shadow-lg">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-extrabold text-white flex items-center gap-1.5">
                    🎨 专属色彩气场 (无极变色)
                  </span>
                  <span className="font-mono text-coal-yellow font-extrabold text-[10px] uppercase">
                    {customColor}
                  </span>
                </div>
                
                {/* Hue slider */}
                <div className="flex items-center gap-2">
                  <input 
                    type="range"
                    min="0"
                    max="360"
                    onChange={(e) => {
                      const hue = e.target.value;
                      if (onChangeColor) onChangeColor(`hsl(${hue}, 100%, 50%)`);
                    }}
                    className="flex-1 h-1.5 rounded-lg appearance-none cursor-pointer bg-gradient-to-r from-red-500 via-yellow-500 via-green-500 via-blue-500 to-purple-500"
                  />
                  
                  {/* Color picker box */}
                  <div className="relative w-4 h-4 rounded-full overflow-hidden border border-white/20 flex-shrink-0 cursor-pointer bg-coal-yellow">
                    <input 
                      type="color"
                      value={customColor.startsWith("hsl") ? "#D9FF00" : customColor}
                      onChange={(e) => {
                        if (onChangeColor) onChangeColor(e.target.value);
                      }}
                      className="absolute inset-0 scale-150 cursor-pointer opacity-0"
                    />
                  </div>
                </div>

                {/* Classical presets */}
                <div className="flex justify-between items-center pt-1.5 border-t border-coal-light/40">
                  <span className="text-[9px] text-gray-400">一键切换经典配色:</span>
                  <div className="flex gap-1.5">
                    {[
                      { color: "#D9FF00", label: "⚡" },
                      { color: "#FF7E67", label: "🍑" },
                      { color: "#00F5D4", label: "🌌" },
                      { color: "#C77DFF", label: "🔮" }
                    ].map((preset, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onChangeColor && onChangeColor(preset.color)}
                        className="w-4 h-4 rounded-full flex items-center justify-center text-[8px] border border-white/10 hover:scale-110 active:scale-95 transition-transform"
                        style={{ backgroundColor: preset.color }}
                        title={preset.color}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Standard menus */}
              <div className="bg-[#17171a] border border-coal-light rounded-2xl divide-y divide-coal-light/60 overflow-hidden shadow-lg">
                <button 
                  onClick={() => setScreen("events")}
                  className="w-full p-4 flex justify-between items-center hover:bg-coal-medium text-gray-300 hover:text-white transition-colors"
                >
                  <span className="font-medium flex items-center gap-2">📅 我的活动</span>
                  <ChevronRight className="w-4 h-4 text-gray-600" />
                </button>
                <button 
                  onClick={() => setScreen("my_matches")}
                  className="w-full p-4 flex justify-between items-center hover:bg-coal-medium text-gray-300 hover:text-white transition-colors"
                >
                  <span className="font-medium flex items-center gap-2">💬 我的匹配结果</span>
                  <ChevronRight className="w-4 h-4 text-gray-600" />
                </button>
                <button 
                  onClick={() => setScreen("quiz")}
                  className="w-full p-4 flex justify-between items-center hover:bg-coal-medium text-gray-300 hover:text-white transition-colors"
                >
                  <span className="font-medium flex items-center gap-2">🧠 煤球人格测试</span>
                  <span className="text-[10px] text-coal-yellow font-bold bg-amber-500/15 border border-amber-500/20 px-2 py-0.5 rounded-full ml-auto mr-1">
                    去测测
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-600" />
                </button>
                <div 
                  className="p-4 flex justify-between items-center text-gray-300"
                >
                  <span className="font-medium flex items-center gap-2">📝 资料完善度</span>
                  <span className="text-gray-400 font-bold">80%</span>
                </div>
              </div>
            </div>
          </div>
        );

      case "quiz":
        const currentQ = quizQuestions[quizStep - 1];
        return (
          <div className="flex flex-col justify-between h-full p-6 pb-12 select-none bg-gradient-to-b from-[#111115] to-coal-dark text-left">
            {/* Header bar */}
            <div className="flex justify-between items-center pt-2">
              <button 
                onClick={() => setScreen("profile")}
                className="w-8 h-8 rounded-lg bg-coal-medium hover:bg-coal-light flex items-center justify-center text-gray-400"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="px-3 py-1 rounded-full bg-coal-medium text-[10px] text-coal-yellow font-bold font-mono">
                {currentQ.progress}
              </div>
            </div>

            {/* Question Text */}
            <div className="space-y-6 my-4">
              <span className="text-[11px] font-bold text-coal-yellow font-mono tracking-wider">
                COAL PERSONALITY QUIZ
              </span>
              <h2 className="text-2xl font-black text-white leading-snug font-display">
                {currentQ.q}
              </h2>

              {/* Small cute dynamic character reaction graphic based on step */}
              <div className="w-32 h-32 mx-auto rounded-full overflow-hidden border border-coal-yellow/10 bg-black/40 p-1">
                <img 
                  src={COAL_BALL_IMAGES.main} 
                  alt="Quiz reaction" 
                  className={`w-full h-full object-cover rounded-full ${quizStep % 2 === 0 ? "scale-x-[-1]" : ""}`} 
                />
              </div>
            </div>

            {/* Answer Options */}
            <div className="space-y-3">
              {currentQ.options.map((opt, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSelectQuizOption(opt.value)}
                  className="w-full bg-coal-medium border border-coal-light hover:border-coal-yellow text-gray-200 hover:text-white hover:bg-coal-light p-4 rounded-xl text-xs font-bold transition-all text-left shadow-md flex items-center justify-between active:scale-99"
                >
                  <span>{opt.text}</span>
                  <div className="w-5 h-5 rounded-full border border-coal-light/60 flex items-center justify-center text-[10px] text-gray-500 bg-black/30">
                    {idx === 0 ? "A" : "B"}
                  </div>
                </button>
              ))}
              
              {/* Progress Bar */}
              <div className="pt-4">
                <div className="w-full bg-coal-medium rounded-full h-1.5 overflow-hidden">
                  <div 
                    className="bg-coal-yellow h-full transition-all duration-300"
                    style={{ width: `${(quizStep / quizQuestions.length) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        );

      case "quizResult":
        return (
          <div className="flex flex-col justify-between h-full p-6 pb-10 select-none bg-gradient-to-b from-coal-dark via-[#09090c] to-black text-center overflow-y-auto">
            {/* Header */}
            <div className="space-y-1 pt-4 text-left">
              <span className="text-[9px] font-extrabold text-coal-yellow font-mono tracking-wider">TEST RESULT</span>
              <p className="text-xs text-gray-400">你的煤球社交人格是：</p>
              <h2 className="text-3xl font-black text-coal-yellow font-display leading-tight flex items-center gap-1 animate-pulse">
                “温暖陪伴型”
              </h2>
              <p className="text-[10px] text-gray-500 tracking-wider">真诚 · 细腻 · 慢热</p>
            </div>

            {/* Result Companion Image */}
            <div className="my-2 relative w-full aspect-square flex items-center justify-center max-w-[200px] mx-auto">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(251,191,36,0.15)_0%,transparent_70%)] animate-pulse" />
              <div className="relative w-full h-full rounded-full overflow-hidden border-2 border-coal-yellow/40 shadow-2xl z-10 shadow-black">
                <img src={COAL_BALL_IMAGES.companion} alt="Warm Companion" className="w-full h-full object-cover" />
              </div>
            </div>

            {/* Description card */}
            <div className="bg-coal-medium/90 border border-coal-light p-4 rounded-2xl text-xs text-gray-300 text-left space-y-2 shadow-inner">
              <p className="leading-relaxed">
                你像一颗温暖的小煤球，总能给人安心和舒适的感觉。虽然在人群中你可能会显得比较慢热，有些默默无闻，但只要一旦和对方熟悉起来，你就会百分百展现真诚和暖烘烘的贴心。
              </p>
              <div className="bg-coal-yellow/15 text-coal-yellow font-bold p-2 rounded-lg text-[10px] flex items-center gap-1">
                <Award className="w-3.5 h-3.5 flex-shrink-0" />
                <span>最匹配的同频人：“活泼探索型”（如 ‘微风不燥’）</span>
              </div>
            </div>

            {/* Action buttons */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button 
                  onClick={() => {
                    alert("📷 已将精美的人格卡片保存至您的相册！（演示模拟成功）");
                  }}
                  className="bg-coal-medium border border-coal-light text-white hover:text-coal-yellow font-extrabold py-3.5 rounded-xl transition-all text-xs flex items-center justify-center gap-1"
                >
                  <Share2 className="w-4 h-4 text-coal-yellow" />
                  保存图片
                </button>
                <button 
                  onClick={() => {
                    alert("🔗 人格测试结果链接已复制，去发给你的微信好友吧！");
                  }}
                  className="bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark font-extrabold py-3.5 rounded-xl transition-all text-xs"
                >
                  分享结果
                </button>
              </div>

              <button 
                onClick={handleResetQuiz}
                className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
              >
                重新测试 🔄
              </button>
            </div>
          </div>
        );

      case "cabin":
        return (
          <div className="flex flex-col h-full bg-[#0d0d0f] select-none text-left overflow-hidden">
            {/* Header bar */}
            <div className="flex items-center justify-between p-4 border-b border-coal-light bg-[#121215] flex-shrink-0">
              <button 
                onClick={() => setScreen("home")}
                className="w-8 h-8 rounded-lg bg-coal-medium hover:bg-coal-light flex items-center justify-center text-gray-400 active:scale-95 transition-transform"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-black text-white tracking-wide">🖤 煤球互动舱 🚀</span>
              <div className="w-8 h-8" /> {/* Balance */}
            </div>

            {/* LONG PRESS Surprise Area (Directly copied & scaled from PlaygroundDashboard.tsx!) */}
            <div className="relative p-3 mx-3 mt-3 rounded-2xl bg-gradient-to-b from-[#18181b] to-coal-dark border border-coal-light/60 flex flex-col items-center text-center space-y-2 flex-shrink-0">
              <div className="absolute top-2 left-3 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-coal-yellow animate-pulse" />
                <span className="text-[9px] text-coal-yellow font-bold">煤球好感度乐园</span>
              </div>

              {/* Surprise dialog bubble */}
              <div className="min-h-[34px] w-full flex items-center justify-center pt-2">
                <AnimatePresence mode="wait">
                  {isCabinPressCompleted ? (
                    <motion.div 
                      initial={{ opacity: 0, y: 8, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.95 }}
                      className="bg-coal-yellow text-coal-dark font-extrabold text-[9px] px-3 py-1 rounded-xl relative shadow-md"
                    >
                      <div className="absolute -bottom-1 left-1/2 transform -translate-x-1/2 w-2 h-2 bg-coal-yellow rotate-45" />
                      {cabinPressBubbleText}
                    </motion.div>
                  ) : (
                    <p className="text-[9px] text-gray-400 font-medium italic animate-pulse">
                      {isCabinPressing ? "唔... 煤球正在被揉毛中..." : "长按/按住煤球有惊喜哦！👇"}
                    </p>
                  )}
                </AnimatePresence>
              </div>

              {/* Big Interactive Coal Ball */}
              <div 
                onMouseDown={handleCabinPressStart}
                onMouseUp={handleCabinPressEnd}
                onMouseLeave={handleCabinPressEnd}
                onTouchStart={(e) => {
                  e.preventDefault();
                  handleCabinPressStart();
                }}
                onTouchEnd={handleCabinPressEnd}
                className="relative w-14 h-14 cursor-pointer active:scale-95 transition-transform duration-100"
              >
                {/* Pulsing glows */}
                <div className={`absolute inset-0 rounded-full blur-md transition-all duration-300 ${
                  isCabinPressing ? "bg-amber-500/40 scale-125" : "bg-amber-500/10 scale-100 animate-pulse"
                }`} />
                
                <motion.img 
                  src={COAL_BALL_IMAGES.main} 
                  alt="Big Coal Ball"
                  animate={{
                    scale: isCabinPressing ? 1.15 : 1,
                    rotate: isCabinPressing ? [0, -3, 3, -3, 3, 0] : 0,
                  }}
                  transition={{
                    rotate: { repeat: Infinity, duration: 0.5 },
                    scale: { duration: 0.2 }
                  }}
                  className="w-full h-full object-cover rounded-full border border-coal-yellow/20 relative z-10 shadow-xl shadow-black"
                  referrerPolicy="no-referrer"
                />

                {/* Sparkles particles when pressing */}
                {isCabinPressing && (
                  <div className="absolute -inset-1.5 z-0 pointer-events-none">
                    <div className="absolute top-0 left-1/2 w-1.5 h-1.5 rounded-full bg-coal-yellow animate-ping" />
                    <div className="absolute bottom-1 right-1.5 w-1 h-1 rounded-full bg-orange-400 animate-ping" />
                    <div className="absolute top-3 left-0.5 w-2 h-2 rounded-full bg-yellow-300 animate-ping" />
                  </div>
                )}
              </div>
            </div>

            {/* Cabin Top Selector Tabs */}
            <div className="flex gap-1 bg-[#141416] p-1.5 border-b border-coal-light/60 mt-2 flex-shrink-0">
              {[
                { id: "treehole", name: "心情树洞 🌳", icon: MessageCircle },
                { id: "fortune", name: "今日运势 🔮", icon: Star },
                { id: "feed", name: "喂养煤球 🍭", icon: Heart },
                { id: "suggest", name: "提个建议 📝", icon: HelpCircle }
              ].map(t => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setCabinTab(t.id as any)}
                    className={`flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-lg text-[9px] font-extrabold transition-all ${
                      cabinTab === t.id
                        ? "bg-coal-yellow text-coal-dark shadow-md"
                        : "text-gray-400 hover:text-white"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 stroke-[2]" />
                    <span>{t.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab content scroll/container */}
            <div className="flex-1 p-3 flex flex-col overflow-hidden">
              {cabinTab === "treehole" && (
                <div className="flex flex-col h-full overflow-hidden text-xs">
                  {/* Level & XP bar */}
                  <div className="bg-[#121215] border border-coal-light/70 p-2.5 rounded-xl mb-2 space-y-1 select-none flex-shrink-0">
                    <div className="flex justify-between items-center text-[10px]">
                      <span className="font-extrabold text-white flex items-center gap-1">
                        ⭐ 煤球等级: <span className="text-coal-yellow font-black">Lv.{cabinLevel}</span> ({getCabinLevelTitle(cabinLevel)})
                      </span>
                      <span className="font-mono text-gray-400 font-bold">{cabinXp}/100 XP</span>
                    </div>
                    <div className="w-full bg-black/40 h-1.5 rounded-full overflow-hidden border border-white/5 relative">
                      <div 
                        className="bg-gradient-to-r from-amber-500 to-coal-yellow h-full transition-all duration-500 rounded-full" 
                        style={{ width: `${cabinXp}%` }}
                      />
                    </div>
                  </div>

                  {/* Chat Messages */}
                  <div className="flex-1 overflow-y-auto space-y-2 pr-1 bg-black/10 rounded-xl p-2.5 mb-2 flex flex-col">
                    {cabinChatHistory.map(chat => (
                      <div 
                        key={chat.id} 
                        className={`flex gap-1.5 max-w-[90%] ${chat.role === "user" ? "ml-auto flex-row-reverse" : ""}`}
                      >
                        <div className={`p-2 rounded-xl text-[11px] ${
                          chat.role === "user" 
                            ? "bg-coal-yellow text-coal-dark font-semibold rounded-tr-none" 
                            : "bg-coal-medium border border-coal-light text-gray-200 rounded-tl-none"
                        }`}>
                          <p className="leading-relaxed">{chat.content}</p>
                        </div>
                      </div>
                    ))}
                    {isCabinChatLoading && (
                      <div className="flex gap-1.5 items-center text-gray-400 text-[9px] italic pt-1">
                        <Loader2 className="w-3 h-3 animate-spin text-coal-yellow" />
                        <span>小煤球正在写回复...</span>
                      </div>
                    )}
                    <div ref={cabinChatEndRef} />
                  </div>

                  {/* Input form */}
                  <form onSubmit={handleCabinChatSubmit} className="flex gap-1.5 flex-shrink-0">
                    <input 
                      type="text"
                      placeholder="跟煤球吐槽/分享开心事吧..."
                      value={cabinChatInput}
                      onChange={e => setCabinChatInput(e.target.value)}
                      disabled={isCabinChatLoading}
                      className="flex-1 bg-coal-medium border border-coal-light rounded-xl px-3 py-2 text-white outline-none focus:border-coal-yellow/50 disabled:opacity-50 text-[10px]"
                    />
                    <button 
                      type="submit"
                      disabled={isCabinChatLoading}
                      className="bg-coal-yellow text-coal-dark hover:bg-coal-yellow-dark px-3 rounded-xl flex items-center justify-center disabled:opacity-50 transition-all font-bold"
                    >
                      <Send className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>
                  </form>
                </div>
              )}

              {cabinTab === "fortune" && (
                <div className="flex flex-col h-full justify-between text-xs space-y-2 overflow-y-auto pr-1">
                  <div className="space-y-1">
                    <p className="text-gray-400 font-bold text-[10px]">你现在的真实心情是？</p>
                    <div className="grid grid-cols-5 gap-1">
                      {["平和", "疲惫", "焦虑", "期待", "快乐"].map(m => (
                        <button
                          key={m}
                          onClick={() => setCabinSelectedMood(m)}
                          className={`py-1 rounded-md font-bold text-center border text-[9px] transition-all ${
                            cabinSelectedMood === m
                              ? "bg-coal-yellow border-coal-yellow text-coal-dark"
                              : "bg-coal-medium border-coal-light/60 text-gray-400"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex-1 min-h-[120px] bg-black/20 rounded-xl p-2.5 border border-coal-light/40 flex items-center justify-center">
                    {isCabinFortuneLoading ? (
                      <div className="text-center space-y-1">
                        <RefreshCw className="w-5 h-5 animate-spin text-coal-yellow mx-auto" />
                        <p className="text-[9px] text-gray-400">正在疯狂抖动身体为你祈祷大吉...</p>
                      </div>
                    ) : cabinFortune ? (
                      <div className="w-full text-left space-y-1">
                        <div className="flex justify-between items-center border-b border-coal-light/60 pb-1 mb-1">
                          <span className="font-bold text-coal-yellow text-[10px]">{cabinFortune.title}</span>
                          <span className="text-[9px] font-bold text-emerald-400">好运值: {cabinFortune.luckRate}%</span>
                        </div>
                        <p className="text-[10px] text-gray-200 leading-normal font-sans">{cabinFortune.description}</p>
                        <p className="text-[8px] text-gray-400 font-sans mt-1">💡 煤球小建议: {cabinFortune.suggestion}</p>
                      </div>
                    ) : (
                      <p className="text-[10px] text-gray-500 italic text-center">选择好心情后点击下方，抽出一张煤球御守卡 🔮</p>
                    )}
                  </div>

                  <button 
                    onClick={handleCabinDrawFortune}
                    disabled={isCabinFortuneLoading}
                    className="w-full bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark font-extrabold py-2.5 rounded-xl shadow-md transition-all text-[10px] disabled:opacity-50"
                  >
                    摇一摇运势 🔄
                  </button>
                </div>
              )}

              {cabinTab === "feed" && (
                <div className="flex flex-col h-full justify-between text-xs space-y-2 overflow-y-auto pr-1">
                  <div className="space-y-2">
                    <p className="text-gray-400 font-bold text-[10px]">给煤球投喂心情能量 🍭</p>
                    <p className="text-[9px] text-gray-500">写下今天的心情或鼓励的话，煤球会吸收能量并成长哦！</p>
                    <form onSubmit={handleFeedCoalBall} className="space-y-2 mt-1">
                      <textarea
                        required
                        placeholder="例如: 今天完成了一个重要项目，奖励煤球一颗糖！"
                        value={feedMessage}
                        onChange={e => setFeedMessage(e.target.value)}
                        style={{ resize: "none" }}
                        className="w-full bg-coal-medium border border-coal-light rounded-xl px-2.5 py-2 text-white outline-none focus:border-coal-yellow/50 h-16 text-[10px]"
                      />
                      <button 
                        type="submit"
                        disabled={isFeeding || !feedMessage.trim()}
                        className="w-full bg-coal-yellow text-coal-dark hover:bg-coal-yellow-dark py-2 rounded-xl transition-all font-bold flex items-center justify-center gap-1 text-[10px] disabled:opacity-50"
                      >
                        {isFeeding ? "煤球正在吸收能量..." : "投喂煤球 +10 XP"}
                      </button>
                    </form>
                  </div>
                  {feedResponse && (
                    <div className="p-2.5 bg-coal-medium/50 border border-coal-light rounded-xl text-left mt-1.5">
                      <span className="text-[8px] font-bold text-coal-yellow block mb-0.5">🖤 煤球的回应：</span>
                      <p className="text-[9px] text-gray-300 leading-normal font-sans">{feedResponse}</p>
                    </div>
                  )}
                </div>
              )}

              {cabinTab === "suggest" && (
                <div className="flex flex-col h-full justify-between text-xs space-y-2 overflow-y-auto pr-1">
                  <div className="space-y-1">
                    <p className="text-gray-400 font-bold text-[10px]">对 “嘿煤球” App 的体验建议？</p>
                    <form onSubmit={handleCabinSuggestSubmit} className="space-y-2 mt-1">
                      <textarea
                        required
                        placeholder="例如: 希望能在首页添加小煤球的喂食养成游戏..."
                        value={cabinSuggestInput}
                        onChange={e => setCabinSuggestInput(e.target.value)}
                        style={{ resize: "none" }}
                        className="w-full bg-coal-medium border border-coal-light rounded-xl px-2.5 py-2 text-white outline-none focus:border-coal-yellow/50 h-16 text-[10px]"
                      />
                      <button 
                        type="submit"
                        disabled={isCabinSuggestLoading || !cabinSuggestInput.trim()}
                        className="w-full bg-coal-yellow text-coal-dark hover:bg-coal-yellow-dark py-2 rounded-xl transition-all font-bold flex items-center justify-center gap-1 text-[10px] disabled:opacity-50"
                      >
                        {isCabinSuggestLoading ? "小煤球正在收信中..." : "提交建议给小煤球"}
                      </button>
                    </form>
                  </div>

                  {cabinSuggestResponse && (
                    <div className="p-2.5 bg-coal-medium/50 border border-coal-light rounded-xl text-left mt-1.5">
                      <span className="text-[8px] font-bold text-coal-yellow block mb-0.5">💌 煤球君的回信：</span>
                      <p className="text-[9px] text-gray-300 leading-normal font-sans">{cabinSuggestResponse}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );

      case "my_matches":
        return (
          <div className="flex flex-col h-full bg-[#0d0d0f] select-none text-left overflow-hidden">
            {/* Header bar */}
            <div className="flex items-center justify-between p-4 border-b border-coal-light bg-[#121215] flex-shrink-0">
              <button 
                onClick={() => setScreen("profile")}
                className="w-8 h-8 rounded-lg bg-coal-medium hover:bg-coal-light flex items-center justify-center text-gray-400 active:scale-95 transition-transform cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-black text-white tracking-wide">🏆 我的匹配结果</span>
              <div className="w-8 h-8" />
            </div>

            {/* Scrollable list content */}
            <div className="flex-1 p-4 space-y-4 overflow-y-auto">
              <div className="space-y-1">
                <h3 className="text-sm font-black text-white">📡 配对雷达结果</h3>
                <p className="text-[10px] text-gray-400">系统根据MBTI性格与共同兴趣深度筛选</p>
              </div>

              {tuesdayMatchStatus === "rejected" || !tuesdayMatch ? (
                <div className="bg-[#141416] border border-coal-light rounded-2xl p-6 text-center space-y-3">
                  <span className="text-3xl block">📭</span>
                  <p className="text-xs text-gray-300 font-bold">暂无生效的匹配</p>
                  <p className="text-[10px] text-gray-500 max-w-[200px] mx-auto leading-relaxed">
                    {tuesdayMatchStatus === "rejected"
                      ? `你已经婉拒了本次周二匹配 (${matchPartnerName})，可以等待下个周二再次发起配对雷达 🔮`
                      : "还没有匹配记录，去首页发起周二匹配吧！"}
                  </p>
                  <button 
                    onClick={() => setScreen("home")}
                    className="mt-2 px-4 py-1.5 bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark text-[10px] font-black rounded-lg transition-all cursor-pointer"
                  >
                    去首页看看
                  </button>
                </div>
              ) : (
                <div className="bg-[#141416] border border-coal-light rounded-2xl overflow-hidden shadow-lg flex flex-col">
                  {/* Card Banner */}
                  <div className="relative w-full aspect-[16/9] bg-gray-800">
                    <img 
                      src={matchPartnerAvatar} 
                      alt="Match cover" 
                      className="w-full h-full object-cover opacity-85"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#141416] via-transparent to-transparent" />
                    <div className="absolute top-3 right-3 bg-coal-yellow text-coal-dark font-black text-[10px] px-2 py-0.5 rounded-full font-mono shadow-md">
                      ⚡ {matchPartnerRate}% 契合度
                    </div>
                  </div>

                  {/* Card Details */}
                  <div className="p-4 space-y-3">
                    <div className="flex justify-between items-baseline">
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-white text-base">{matchPartnerName}</span>
                        <span className="text-[9px] bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 font-bold px-1.5 py-0.25 rounded-md font-mono">
                          {matchPartnerMbti} · {tuesdayMatch?.ageGroup || "95后"}
                        </span>
                      </div>
                      <span className="text-[9.5px] font-black text-emerald-400">
                        {tuesdayMatchStatus === "accepted" ? "🤝 已同意结识" : "✨ 待确认"}
                      </span>
                    </div>

                    <p className="text-[10px] text-gray-300 font-sans leading-relaxed">
                      "{matchPartnerBio}"
                    </p>

                    {/* Common Tags */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {matchPartnerInterests.map(tag => (
                        <span key={tag} className="text-[8.5px] font-bold text-coal-yellow bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    {tuesdayMatchStatus === "accepted" && (
                      <button
                        onClick={openFriendChat}
                        className="w-full bg-coal-yellow hover:bg-coal-yellow-dark text-coal-dark text-[10px] font-black py-2 rounded-xl transition-all"
                      >
                        开始私聊 💬
                      </button>
                    )}

                    {/* Simple details banner */}
                    <div className="bg-coal-dark/50 border border-[#2c2c2e] p-2.5 rounded-xl mt-1 text-[9px] text-gray-400 space-y-1">
                      <p>✨ **共同标签**：露营、桌游聚会、爵士 Livehouse</p>
                      <p>🖤 **联系频率**：由系统在同意后安全推送社交ID</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  // Helper renderer for Bottom Navigation Bar
  const renderBottomBar = (active: "home" | "events" | "profile") => {
    return (
      <div className="border-t border-coal-light bg-[#0f0f11] p-4 pt-3 pb-5 flex justify-around items-center absolute bottom-0 inset-x-0 z-30">
        <button 
          onClick={() => setScreen("events")}
          className={`flex flex-col items-center gap-1 ${active === "events" ? "text-coal-yellow" : "text-gray-500 hover:text-gray-300"}`}
        >
          <Calendar className="w-5 h-5 stroke-[2]" />
          <span className="text-[10px] font-bold">活动</span>
        </button>
        
        <div className="relative">
          <button 
            onMouseDown={() => {
              if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = setTimeout(() => {
                setScreen("cabin");
                setShowLongPressHint(false);
                // Sound simulation haptic huff
                try {
                  const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
                  const osc = audioCtx.createOscillator();
                  const gain = audioCtx.createGain();
                  osc.connect(gain);
                  gain.connect(audioCtx.destination);
                  osc.type = "sine";
                  osc.frequency.setValueAtTime(600, audioCtx.currentTime); 
                  gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
                  osc.start();
                  osc.stop(audioCtx.currentTime + 0.15);
                } catch (e) {}
              }, 600);
            }}
            onMouseUp={() => {
              if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            onMouseLeave={() => {
              if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            onTouchStart={() => {
              if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = setTimeout(() => {
                setScreen("cabin");
                setShowLongPressHint(false);
                try {
                  const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
                  const osc = audioCtx.createOscillator();
                  const gain = audioCtx.createGain();
                  osc.connect(gain);
                  gain.connect(audioCtx.destination);
                  osc.type = "sine";
                  osc.frequency.setValueAtTime(600, audioCtx.currentTime); 
                  gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
                  osc.start();
                  osc.stop(audioCtx.currentTime + 0.15);
                } catch (e) {}
              }, 600);
            }}
            onTouchEnd={() => {
              if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            onClick={() => {
              setScreen("home");
            }}
            className="relative -top-5 w-12 h-12 rounded-full bg-coal-yellow text-coal-dark flex items-center justify-center shadow-lg shadow-coal-yellow/10 border-4 border-coal-dark active:scale-95 transition-transform cursor-pointer"
          >
            <img src={COAL_BALL_IMAGES.main} alt="Center App icon" className="w-7 h-7 object-cover rounded-full" />
          </button>

          {showLongPressHint && (
            <div className="absolute -top-14 left-1/2 transform -translate-x-1/2 bg-coal-yellow text-coal-dark text-[8px] font-black py-0.5 px-2 rounded-md whitespace-nowrap shadow-xl animate-bounce pointer-events-none">
              💡 长按进入互动舱
              <div className="absolute -bottom-1 left-1/2 transform -translate-x-1/2 w-1.5 h-1.5 bg-coal-yellow rotate-45" />
            </div>
          )}
        </div>

        <button 
          onClick={() => setScreen("profile")}
          className={`flex flex-col items-center gap-1 ${active === "profile" ? "text-coal-yellow" : "text-gray-500 hover:text-gray-300"}`}
        >
          <User className="w-5 h-5 stroke-[2]" />
          <span className="text-[10px] font-bold">我的</span>
        </button>
      </div>
    );
  };

  const showBottomBar = ["home", "events", "profile", "my_matches"].includes(currentScreen);

  return (
    <div id="phone-simulator-shell" className="relative mx-auto w-full max-w-[340px] aspect-[9/19] rounded-[44px] border-[10px] border-[#2c2c2e] bg-[#0b0b0c] shadow-[0_0_50px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden select-none">
      {/* Phone Notch */}
      <div className="absolute top-0 inset-x-0 h-6 bg-[#2c2c2e] rounded-b-[20px] flex justify-center items-center z-50 pointer-events-none">
        <div className="w-20 h-3.5 bg-[#0b0b0c] rounded-full flex items-center justify-between px-2.5">
          <div className="w-1.5 h-1.5 rounded-full bg-[#1c1c1e]" />
          <div className="w-7 h-1 bg-[#1c1c1e] rounded-full" />
        </div>
      </div>

      {/* Phone Status Bar (WiFi, Time, Battery) */}
      <div className="h-6 bg-[#0f0f11] flex justify-between items-center px-6 text-[10px] font-bold font-mono text-gray-400 select-none z-40 relative">
        <span className="text-[9.5px]">{time || "12:00"}</span>
        <div className="flex items-center gap-1.5">
          <span>5G</span>
          <div className="w-4 h-2 border border-gray-500 rounded-sm p-0.25 flex items-center">
            <div className="h-full w-4/5 bg-gray-400 rounded-2xs" />
          </div>
        </div>
      </div>

      {/* Main Screen Content Frame */}
      <div className={`flex-1 relative overflow-hidden ${showBottomBar ? "pb-[64px]" : ""}`}>
        <AnimatePresence mode="wait">
          <motion.div
            key={currentScreen}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.20, ease: "easeOut" }}
            className="w-full h-full overflow-hidden"
          >
            {renderScreenContent()}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Persistent Bottom Nav Bar rendered outside transitions */}
      {showBottomBar && renderBottomBar(
        currentScreen === "my_matches" ? "profile" : currentScreen as any
      )}

      {/* Home Indicator Bar */}
      <div className="absolute bottom-1.5 inset-x-0 h-1 bg-gray-600/50 w-24 mx-auto rounded-full z-40 pointer-events-none" />

      {/* Friend Chat Modal */}
      <AnimatePresence>
        {friendChatOpen && tuesdayMatch && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute inset-0 z-50 bg-[#0b0b0c] flex flex-col"
          >
            <div className="flex items-center justify-between p-4 border-b border-coal-light bg-[#121215]">
              <button
                onClick={() => setFriendChatOpen(false)}
                className="w-8 h-8 rounded-lg bg-coal-medium hover:bg-coal-light flex items-center justify-center text-gray-400"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="text-center">
                <p className="text-xs font-black text-white">{matchPartnerName}</p>
                <p className="text-[9px] text-emerald-400">在线 · 匹配好友</p>
              </div>
              <div className="w-8 h-8" />
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {chatMessages.map(msg => (
                <div
                  key={msg.id}
                  className={`flex gap-2 max-w-[85%] ${msg.role === "user" ? "ml-auto flex-row-reverse" : ""}`}
                >
                  <div className={`p-2.5 rounded-xl text-[11px] ${
                    msg.role === "user"
                      ? "bg-coal-yellow text-coal-dark font-semibold rounded-tr-none"
                      : "bg-coal-medium border border-coal-light text-gray-200 rounded-tl-none"
                  }`}>
                    <p className="leading-relaxed">{msg.content}</p>
                    <span className="text-[8px] opacity-60 mt-1 block">{msg.timestamp}</span>
                  </div>
                </div>
              ))}
              {isSendingChat && (
                <div className="flex gap-2 items-center text-gray-400 text-[9px] italic">
                  <Loader2 className="w-3 h-3 animate-spin text-coal-yellow" />
                  <span>对方正在输入...</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => { e.preventDefault(); handleSendFriendMessage(); }}
              className="p-3 border-t border-coal-light flex gap-2 bg-[#0f0f11]"
            >
              <input
                type="text"
                value={inputChatText}
                onChange={e => setInputChatText(e.target.value)}
                placeholder="跟匹配好友打个招呼..."
                disabled={isSendingChat}
                className="flex-1 bg-coal-medium border border-coal-light rounded-xl px-3 py-2 text-white outline-none focus:border-coal-yellow/50 text-[11px] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!inputChatText.trim() || isSendingChat}
                className="w-10 h-10 bg-coal-yellow text-coal-dark rounded-xl flex items-center justify-center disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
