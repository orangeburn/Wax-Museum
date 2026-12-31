import type { StoryGameMode, Stats, SkillKey, ResolutionTier } from './types.js';

export interface CheckReceipt {
  skill: SkillKey;
  difficulty: number;
  bonus: number;
  danger: number;
  roll: number;
  score: number;
  tier: ResolutionTier;
}

export interface RoomSetup {
  prompt: string;
  storyGameMode: StoryGameMode;
  playerCount: number;
  roundCount?: number;
}

export interface RoomView {
  id: string;
  revision: number;
  phase: 'lobby' | 'playing' | 'ended';
  title: string;
  opening: string;
  objective: string;
  mode: StoryGameMode;
  round: number;
  limit?: number;
  host: boolean;
  mySeat?: string;
  current?: string;
  danger?: number;
  cast: Array<{id: string; name: string; identity: string; human: boolean; out: boolean;
    initiative?: number; ap?: number; stats?: Stats; trait?: string}>;
  me?: {
    id: string;
    secret: string;
    agenda: string;
    achieved?: string;
    condition: string;
    canSpeak?: boolean;
    hp?: number;
    san?: number;
    place: string;
    scene: string;
    nearby: string[];
    inventory: string[];
    objects: string[];
    guide?: string;
    memories: Array<{round: number; text: string; intent?: string; check?: CheckReceipt}>;
  };
  ending?: string;
}
