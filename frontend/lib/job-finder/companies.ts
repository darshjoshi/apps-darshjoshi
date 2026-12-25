/** Companies the tool knows: which job board is theirs, and which ones suit a role. */

import type { Candidate, Provider } from './liveJobs';

/**
 * Boards whose address cannot be guessed from the company name, or where the guess finds another
 * business. Checked against the name each board gives itself. Staffing agencies and test accounts are left out.
 * Partly from github.com/gilmetdinov/ats-job-boards (CC0).
 */
const BOARDS: Partial<Record<Provider, Record<string, string>>> = {
  greenhouse: {
    'Accenture Federal Services': 'accenturefederalservices',
    ALO: 'aloyoga',
    'Alo Yoga': 'aloyoga',
    Anduril: 'andurilindustries',
    Archer: 'archer56',
    'Archer Aviation': 'archer56',
    ARCO: 'arco',
    'AST SpaceMobile': 'astspacemobile',
    'Benchmark Physical Therapy': 'benchmarkpt',
    Castelion: 'castelioncorporation',
    'Cockroach Labs': 'cockroachlabs',
    CockroachDB: 'cockroachlabs',
    DoorDash: 'doordashusa',
    EquipmentShare: 'equipmentsharecom',
    'EOS Fitness': 'eosfitness',
    Everpure: 'purestorage',
    Figure: 'figureai',
    'Figure AI': 'figureai',
    Glean: 'gleanwork',
    'Holder Construction': 'holderconstruction',
    Langan: 'langanengineeringandenvironmentalservicesllc',
    Lucid: 'lucidmotors',
    'Morgan & Morgan': 'morganmorganjobsapplynow',
    'Pure Storage': 'purestorage',
    Razorpay: 'razorpaysoftwareprivatelimited',
    'Relativity Space': 'relativity',
    TEGNA: 'tegnainc',
    'Upstream Rehabilitation': 'urpt',
    'Veterinary Emergency Group': 'veterinaryemergencygroupst',
    VitalCaring: 'vitalcaringgroup',
    'Western Veterinary Partners': 'westernveterinarypartnersllc',
    Wikimedia: 'wikimedia',
    Zipline: 'flyzipline',
  },
  lever: {
    GRAIL: 'grailbio',
    LifeStance: 'lifestance',
    'LifeStance Health': 'lifestance',
  },
  ashby: {
    Marqeta: 'marqeta-inc',
    Runway: 'runway-ml',
    Watershed: 'watershed',
  },
  smartrecruiters: {
    AbbVie: 'AbbVie',
    AECOM: 'AECOM2',
    'Alliance Animal Health': 'AllianceAnimalHealth',
    Bosch: 'BoschGroup',
    'Boyd Gaming': 'BoydGaming',
    'City of New York': 'CityOfNewYork',
    "Domino's": 'Dominos',
    Dominos: 'Dominos',
    Equinox: 'Equinox',
    Eurofins: 'Eurofins',
    'H&M': 'HMGroup',
    'Henry Ford Health': 'HenryFordHealth1',
    'Home Instead': 'HomeInsteadCare',
    Intuitive: 'Intuitive',
    'Intuitive Surgical': 'Intuitive',
    'Munson Healthcare': 'MunsonHealthcare1',
    'National Vision': 'NationalVision1',
    'Northwestern Medicine': 'NorthwesternMedicine',
    'Pilot Company': 'PilotCompany',
    Primark: 'Primark',
    Ramboll: 'Ramboll3',
    'Red Bull': 'RedBull',
    Rexel: 'REXEL1',
    SGS: 'SGS',
    Sika: 'SikaAG',
    SOCOTEC: 'Socotec',
    'Sopra Steria': 'SopraSteria1',
    'Turner & Townsend': 'TurnerTownsend',
    Wabtec: 'Wabtec',
  },
  workable: {
    'Activate Care': 'activatecare',
    AdvisaCare: 'advisacare-2',
    'Albireo Energy': 'albireo-energy',
    'Amazing Care': 'amazingcarecareers',
    'Bassett Healthcare Network': 'bassett-healthcare-network',
    'Benchmark Utility Services': 'benchmark-utility-services',
  },
};

/** By lower-case company name. */
export const COMPANY_BOARDS = new Map<string, Candidate>(
  Object.entries(BOARDS).flatMap(([provider, boards]) =>
    Object.entries(boards).map(([name, slug]) => [name.toLowerCase(), { provider: provider as Provider, slug }] as const)
  )
);

/** Small, quick boards of technology companies. */
export const TECH_STARTERS = [
  'Stripe', 'Airbnb', 'Figma', 'Databricks', 'Anthropic', 'Reddit', 'Robinhood', 'Pinterest', 'Lyft', 'Duolingo',
];

/** Large employers with many kinds of office jobs. Also used for titles we do not know. */
const OFFICE_STARTERS = [
  'City of New York', 'AbbVie', 'SpaceX', 'Verkada', 'Okta', 'Robinhood', 'Anthropic', 'Stripe', 'EquipmentShare',
  'One Medical',
];

/**
 * Companies that hire for each kind of work, so a nurse does not start with Stripe. The first
 * match wins. Picked by how many recent United States jobs each board had, see benchmark/README.md.
 */
const STARTERS: { words: RegExp; companies: string[] }[] = [
  // First, because "IT Project Manager" and "Server Engineer" are technology jobs.
  {
    words:
      /\b(software|web|cloud|devops|machine learning|cyber\w*|ux|it|technical|qa|quality assurance|(data|server|driver|platform|security|network) (engineer|scientist)|product (manager|designer))\b/i,
    companies: TECH_STARTERS,
  },
  {
    words: /\b(veterinar(y|ian)|vet tech\w*|animal)\b/i,
    companies: ['Veterinary Emergency Group', 'Alliance Animal Health', 'Western Veterinary Partners', 'Veterinary Practice Partners'],
  },
  {
    words:
      /\b(nurs(e|ing)|rn|lpn|cna|medical|clinical|clinic|patient|physicians?|doctor|surg(eon|ical)|therap(y|ist)|counselor|social worker|caregiver|home health|health aide|pharmac(y|ist)|phlebotomist|radiolog\w*|sonographer|dent(al|ist)|dietitian|paramedic|psychiatr\w*|psycholog\w*|hospital)\b/i,
    companies: [
      'Northwestern Medicine', 'Henry Ford Health', 'Munson Healthcare', 'AdvisaCare', 'LifeStance',
      'VitalCaring', 'ConvenientMD', 'One Medical', 'Benchmark Physical Therapy',
    ],
  },
  {
    words:
      /\b(project (manager|coordinator|engineer|director|controls)|construction|civil|structural|superintendent|estimator|surveyor|architectural|environmental|plumber|carpenter)\b/i,
    companies: [
      'Turner & Townsend', 'AECOM', 'City of New York', 'Langan', 'Loenbro', 'ARCO', 'Ramboll', 'SOCOTEC', 'AbbVie',
    ],
  },
  {
    words:
      /\b(mechanical|electrical|manufacturing|industrial|aerospace|(quality|process) (engineer|technician|inspector|control)|welder|machinist|technician|mechanic|electrician|maintenance|avionics|propulsion)\b/i,
    companies: ['SpaceX', 'Anduril', 'Intuitive', 'Rocket Lab', 'Relativity Space', 'Wabtec', 'Axon', 'EquipmentShare'],
  },
  {
    words:
      /\b(retail|store|cashier|warehouse|driver|delivery|customer service|sales associate|shift|barista|cook|server|optician|stylist|merchandis\w+)\b/i,
    companies: ["Domino's", 'EquipmentShare', 'Rexel', 'National Vision', 'ALO', 'Primark', 'H&M', 'Pilot Company'],
  },
  {
    words:
      /\b(engineer|developer|programmer|designer|researcher|scientist|product|data (engineer|scientist)|account executive|sales|customer success|program manager)\b/i,
    companies: TECH_STARTERS,
  },
  { words: /./, companies: OFFICE_STARTERS },
];

/** The companies a search starts with when the visitor has not picked any. */
export const startersFor = (title: string): string[] =>
  STARTERS.find((s) => s.words.test(title))?.companies ?? TECH_STARTERS;

/** True when the list is one of the sets above, so nobody chose it and it may change with the title. */
export function isStarterSet(companies: string[]): boolean {
  const key = companies.join().toLowerCase();
  return STARTERS.some((s) => s.companies.join().toLowerCase() === key);
}

/** One tap away in the company picker. */
export const SUGGESTED_COMPANIES = [
  'OpenAI', 'Palantir', 'Coinbase', 'Cloudflare', 'Datadog', 'Notion', 'Ramp', 'Discord', 'Dropbox', 'Instacart',
  'MongoDB', 'Snowflake', 'Plaid', 'Asana', 'Brex', 'Scale AI', 'Roblox', 'Okta', 'Twilio', 'Vercel', 'GitLab',
  'Affirm', 'SoFi', 'Block', 'Gusto', 'Oscar', 'Perplexity', 'Peloton', 'SpaceX', 'Anduril', 'AECOM', 'AbbVie',
  'City of New York', 'Henry Ford Health', 'LifeStance', "Domino's",
];
