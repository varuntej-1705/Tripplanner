/**
 * Deterministic vibrant colour identity per destination city.
 * Gives each trip room, swipe deck, and travel passport its own bold visual personality
 * while keeping readable contrast in dark & light themes.
 */

export interface CityTheme {
  label: string;
  /** Tailwind background gradient classes for hero headers & fallback cards */
  gradient: string;
  /** Solid accent color CSS value (used for passport ink, stamp borders, celebration bursts) */
  accentHex: string;
  /** Secondary pastel/warm accent hex for confetti & layered chips */
  secondaryHex: string;
  /** Subtle stamp label on passport cover */
  code: string;
}

const CITY_THEMES: Array<{ match: RegExp; theme: CityTheme }> = [
  {
    match: /jaipur|jodhpur|jaisalmer|pushkar|bikaner|rajasthan/i,
    theme: {
      label: "Pink & Sandstone",
      gradient: "from-[#e11d74] via-[#f472b6] to-[#f59e0b]",
      accentHex: "#f472b6",
      secondaryHex: "#fbbf24",
      code: "RAJ",
    },
  },
  {
    match: /udaipur|mount abu/i,
    theme: {
      label: "Lake Saffron",
      gradient: "from-[#d97706] via-[#f59e0b] to-[#fde047]",
      accentHex: "#fbbf24",
      secondaryHex: "#f97316",
      code: "UDR",
    },
  },
  {
    match: /goa|panaji|panjim|calangute|baga|anjuna|varkala|pondicherry|puducherry/i,
    theme: {
      label: "Coastal Coral",
      gradient: "from-[#0d9488] via-[#2dd4bf] to-[#fb7185]",
      accentHex: "#2dd4bf",
      secondaryHex: "#fb7185",
      code: "COAST",
    },
  },
  {
    match: /munnar|kochi|alleppey|alappuzha|wayanad|kerala|coorg|madikeri|chikmagalur|ooty/i,
    theme: {
      label: "Emerald Hills",
      gradient: "from-[#047857] via-[#10b981] to-[#8bcf8b]",
      accentHex: "#34d399",
      secondaryHex: "#8bcf8b",
      code: "HILLS",
    },
  },
  {
    match: /ladakh|leh|manali|shimla|spiti|kasol|dharamshala|mcleod|rishikesh|mussoorie|nainital|darjeeling|gangtok|sikkim|kashmir|srinagar/i,
    theme: {
      label: "Glacier Sky",
      gradient: "from-[#0369a1] via-[#38bdf8] to-[#818cf8]",
      accentHex: "#38bdf8",
      secondaryHex: "#818cf8",
      code: "PEAK",
    },
  },
  {
    match: /tirupati|araku|visakhapatnam|vizag|vijayawada|hyderabad|andhra|telangana/i,
    theme: {
      label: "Deccan Gold",
      gradient: "from-[#0f766e] via-[#8bcf8b] to-[#facc15]",
      accentHex: "#8bcf8b",
      secondaryHex: "#facc15",
      code: "DEC",
    },
  },
  {
    match: /varanasi|banaras|ayodhya|hampi|mysuru|mysore|madurai|chennai|mahabalipuram|tanjore/i,
    theme: {
      label: "Temple Marigold",
      gradient: "from-[#c2410c] via-[#fb923c] to-[#fdd775]",
      accentHex: "#fb923c",
      secondaryHex: "#fdd775",
      code: "HERIT",
    },
  },
  {
    match: /mumbai|pune|bengaluru|bangalore|delhi|kolkata|ahmedabad|chandigarh/i,
    theme: {
      label: "Electric City",
      gradient: "from-[#6d28d9] via-[#9280e3] to-[#f7a6c0]",
      accentHex: "#9280e3",
      secondaryHex: "#f7a6c0",
      code: "METRO",
    },
  },
];

const FALLBACK_THEMES: CityTheme[] = [
  {
    label: "Mint Horizon",
    gradient: "from-[#0f766e] via-[#34d399] to-[#8bcf8b]",
    accentHex: "#8bcf8b",
    secondaryHex: "#fdd775",
    code: "IND",
  },
  {
    label: "Violet Dusk",
    gradient: "from-[#5b21b6] via-[#9280e3] to-[#f7a6c0]",
    accentHex: "#9280e3",
    secondaryHex: "#f7a6c0",
    code: "IND",
  },
  {
    label: "Amber Trail",
    gradient: "from-[#b45309] via-[#f59e0b] to-[#fdd775]",
    accentHex: "#fdd775",
    secondaryHex: "#fb7185",
    code: "IND",
  },
];

export function cityThemeFor(destinationName: string): CityTheme {
  const hit = CITY_THEMES.find((entry) => entry.match.test(destinationName));
  if (hit) return hit.theme;
  let hash = 0;
  for (let i = 0; i < destinationName.length; i++) {
    hash = (hash * 31 + destinationName.charCodeAt(i)) >>> 0;
  }
  const city = destinationName.split(",")[0]?.trim() || "IND";
  const base = FALLBACK_THEMES[hash % FALLBACK_THEMES.length]!;
  return {
    ...base,
    code: city.replace(/[^a-zA-Z]/g, "").slice(0, 3).toUpperCase() || "IND",
  };
}
