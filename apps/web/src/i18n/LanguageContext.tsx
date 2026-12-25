import { createContext, useContext, useState, type ReactNode } from 'react';

export type Lang = 'en' | 'ta';

const DICT: Record<string, { en: string; ta: string }> = {
  'nav.stays': { en: 'Stays', ta: 'தங்குமிடங்கள்' },
  'nav.membership': { en: 'Membership', ta: 'உறுப்பினர் திட்டம்' },
  'nav.events': { en: 'Events', ta: 'நிகழ்வுகள்' },
  'nav.listProperty': { en: 'List Property', ta: 'சொத்து சேர்க்க' },
  'nav.investors': { en: 'Investors', ta: 'முதலீட்டாளர்கள்' },
  'nav.support': { en: 'Support', ta: 'உதவி' },
  'nav.signIn': { en: 'Sign In', ta: 'உள்நுழைய' },
  'nav.join': { en: 'Join Brindhavan', ta: 'பிருந்தாவனத்தில் இணைய' },
  'nav.dashboard': { en: 'Dashboard', ta: 'கட்டுப்பாட்டு பலகை' },
  'nav.signOut': { en: 'Sign Out', ta: 'வெளியேற' },
  'hero.eyebrow': { en: 'Private Individual Membership Hospitality', ta: 'தனிநபர் உறுப்பினர் விருந்தோம்பல் தளம்' },
  'hero.title': {
    en: 'Curated Resorts, Villas & Celebrations Across India',
    ta: 'சிறந்த ஓய்வு விடுதிகள், வில்லாக்கள் மற்றும் விழா இடங்கள்',
  },
  'hero.subtitle': {
    en: 'One personal membership unlocks instant room confirmations at Brindhavan-owned retreats, verified partner estates, and bespoke event venues.',
    ta: 'ஒரே தனிநபர் உறுப்பினர் அட்டை மூலம் உடனடி அறை முன்பதிவு மற்றும் விழா இடங்களை உறுதி செய்யுங்கள்.',
  },
  'hero.explore': { en: 'Explore Stays', ta: 'தங்குமிடங்களைப் பார்க்க' },
};

interface LanguageCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  toggleLang: () => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageCtx>({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
  t: (k) => k,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('brv_lang') === 'ta' ? 'ta' : 'en'));

  const setLang = (next: Lang) => {
    setLangState(next);
    localStorage.setItem('brv_lang', next);
  };

  const toggleLang = () => setLang(lang === 'en' ? 'ta' : 'en');
  const t = (key: string) => DICT[key]?.[lang] ?? DICT[key]?.en ?? key;

  return <LanguageContext.Provider value={{ lang, setLang, toggleLang, t }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
