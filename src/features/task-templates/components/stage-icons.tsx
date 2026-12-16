import {
  BookOpen,
  Briefcase,
  CalendarDays,
  FileText,
  GraduationCap,
  HeartHandshake,
  House,
  IdCard,
  Landmark,
  MessageCircle,
  Plane,
  type LucideIcon,
} from "lucide-react";
import type { StageIcon } from "../tree-schema";

/** The lucide icon for each stage icon name (the app uses the same names in 35.4). */
export const stageIcons: Record<StageIcon, LucideIcon> = {
  "book-open": BookOpen,
  briefcase: Briefcase,
  "graduation-cap": GraduationCap,
  plane: Plane,
  house: House,
  "file-text": FileText,
  calendar: CalendarDays,
  "heart-handshake": HeartHandshake,
};

/** The built-in stages' icons, matching the app's roadmap (chat, document, building, ID card, plane, cap). */
export const builtInStageIcons: Record<string, LucideIcon> = {
  consultation: MessageCircle,
  documents: FileText,
  application: Landmark,
  visa: IdCard,
  arrival: Plane,
  study: GraduationCap,
};
