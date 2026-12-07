// Sample entries for the Share a guide and Templates drawers until 13.5 builds them for real.
// 13.5 deletes this file, MockDrawer.tsx and the `inboxWorkspace.action.mock` keys.
type Locale = "en" | "my";
export type MockEntry = { id: string; title: Record<Locale, string>; detail: Record<Locale, string> };

export const mockGuides: MockEntry[] = [
  {
    id: "passport",
    title: { en: "Passport copy guide", my: "ပတ်စပို့မိတ္တူ လမ်းညွှန်" },
    detail: { en: "Scan the photo page in color with all four corners visible.", my: "ဓာတ်ပုံစာမျက်နှာကို ထောင့်လေးထောင့်စလုံးပါအောင် အရောင်ဖြင့် စကင်ဖတ်ပါ။" },
  },
  {
    id: "topik",
    title: { en: "TOPIK preparation guide", my: "TOPIK ပြင်ဆင်မှု လမ်းညွှန်" },
    detail: { en: "Check your target level and the registration window.", my: "ပန်းတိုင်အဆင့်နှင့် စာရင်းသွင်းရမည့်ကာလကို စစ်ဆေးပါ။" },
  },
  {
    id: "consultation",
    title: { en: "Consultation preparation guide", my: "ဆွေးနွေးမှု ပြင်ဆင်မှု လမ်းညွှန်" },
    detail: { en: "Bring your questions and the documents you already have.", my: "မေးခွန်းများနှင့် ရှိပြီးသား စာရွက်စာတမ်းများကို ယူလာပါ။" },
  },
];

export const mockTemplates: MockEntry[] = [
  {
    id: "received",
    title: { en: "Got your file", my: "ဖိုင်ရရှိပြီ" },
    detail: { en: "Thanks, we received it and will check it today.", my: "ကျေးဇူးတင်ပါတယ်၊ ဖိုင်ရရှိပြီး ယနေ့ စစ်ဆေးပေးပါမယ်။" },
  },
  {
    id: "reminder",
    title: { en: "Gentle reminder", my: "သတိပေးချက်" },
    detail: { en: "A quick reminder about the file we asked for.", my: "တောင်းထားသော ဖိုင်အတွက် သတိပေးလိုပါတယ်။" },
  },
  {
    id: "welcome",
    title: { en: "Welcome", my: "ကြိုဆိုပါတယ်" },
    detail: { en: "Welcome to Meetta. Ask us anything here.", my: "Meetta မှ ကြိုဆိုပါတယ်။ ဤနေရာတွင် မည်သည့်အရာမဆို မေးနိုင်ပါတယ်။" },
  },
];
