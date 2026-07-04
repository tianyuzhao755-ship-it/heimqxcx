export interface EventItem {
  id: string;
  title: string;
  category: "全部" | "户外" | "桌游" | "音乐" | "展览";
  date: string;
  location: string;
  distance: string;
  capacity: string;
  currentCount: number;
  maxCount: number;
  image: string;
  creator: {
    name: string;
    avatar: string;
  };
  participants: string[]; // list of avatar initials or names
  joined?: boolean;
}

export interface MatchProfile {
  name: string;
  avatar: string;
  matchRate: number;
  ageGroup: string;
  mbti: string;
  city: string;
  bio: string;
  commonInterests: string[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "coal" | "friend";
  content: string;
  timestamp: string;
}

export interface FortuneResult {
  title: string;
  luckRate: number;
  suggestion: string;
  description: string;
}

export type ScreenType =
  | "welcome"
  | "home"
  | "matching"
  | "matched"
  | "events"
  | "profile"
  | "quiz"
  | "quizResult"
  | "cabin"
  | "my_matches";
