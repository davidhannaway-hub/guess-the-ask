// NYC, San Francisco, Boston, Chicago and Seattle only. Metadata is about the listed property, not the
// listing's scraped search bucket. A neighborhood is either corroborated by the
// description or an exact named neighborhood from the listing feed.
const MIX_CITIES = ['usc-nyc', 'usc-sf', 'usc-boston', 'usc-chicago', 'usc-seattle'];
export const cityMixEnabled = c => MIX_CITIES.includes(c);

export const cityTypeLabels = Object.freeze({
  house: 'house', condo: 'condo', 'co-op': 'co-op', townhouse: 'townhouse',
  tic: 'TIC', 'multi-family': 'multi-family home', apartment: 'apartment',
});
export const unitType = t => ['condo', 'co-op', 'tic', 'apartment'].includes(t);

const strip = s => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const fold = s => strip(s).toLowerCase().replace(/’/g, "'").replace(/\./g, '').replace(/\s+/g, ' ');
const typeToken = s => fold(s).replace(/[_-]/g, ' ');

export function classifyCityHome(h) {
  const t = typeToken(h.type);
  const title = strip(h.titleRaw || h.title || '');
  // Later copy often mentions nearby condo developments, comparable properties,
  // conversion potential or extra suites that aren't being sold on their own.
  const text = strip(h.text).slice(0, 360);
  const strong = `${title} \n ${text}`;
  if (/^(tic|tenancy in common)$/.test(t) || /\btenancy[ -]in[ -]common\b|\bone of \d+ (?:\w+ ){0,3}TIC['’]?s?\b|\bTIC (?:unit|flat|interest|ownership|residence)\b/i.test(strong)) return 'tic';
  if (/^co ?ops?$|^cooperative$/.test(t) || /\b(?:co-op|cooperative) (?:unit|apartment|residence)\b/i.test(strong)) return 'co-op';
  if (/^condos?$|^condominiums?$|^condo townhome$/.test(t) || /\b(?:this|[1-9][- ]bedroom|newly renovated|renovated) (?:\w+ ){0,2}condominium\b/i.test(strong)) return 'condo';
  if (/^multifamily$|^multi family(?: home)?$|^duplex(?: triplex)?$|^triplex$|^quadruplex$/.test(t) || /\b(?:legal|detached|semidetached|semi-detached|brick|this|[1-9][- ]bedroom) (?:[\w-]+ ){0,2}(?:two|three|four|multi)[ -]family (?:house|home|property)\b/i.test(strong)) return 'multi-family';
  if (/^town ?(?:homes?|houses?)$|^row ?houses?$/.test(t) || /\b(?:townhouse|townhome|rowhouse)\b/i.test(title) || /\b(?:this|brick|attached|semi-attached|renovated) (?:[\w-]+ ){0,3}(?:townhouse|townhome|rowhouse)\b/i.test(text)) return 'townhouse';
  if (/^apartments?$|^flats?$|^studios?$/.test(t) || /\bhalf[- ]floor flat\b/i.test(strong)) return 'apartment';
  if (/^single ?family(?: home| residence)?$|^house$|^detached(?: house| home)?$|^bungalow$|^cottage$/.test(t)) return 'house';
  return null;
}

const nyc = [
  'Astoria','Auburndale','Bay Ridge','Bayside','Bedford-Stuyvesant','Bensonhurst','Bergen Beach','Briarwood',
  'Brighton Beach','Brooklyn Heights','Brownsville','Bushwick','Cambria Heights','Canarsie','Carroll Gardens',
  'Chelsea','Chinatown','City Island','Civic Center','Clinton Hill','Cobble Hill','College Point','Coney Island',
  'Corona','Crown Heights','Dongan Hills','Downtown Brooklyn','Dyker Heights','East Elmhurst','East Flatbush',
  'East Harlem','East New York','East Village','Elmhurst','Far Rockaway','Financial District','Flatbush',
  'Flatiron District','Flatlands','Flushing','Forest Hills','Fort Greene','Fort Hamilton','Fresh Meadows',
  'Glendale','Gowanus','Gramercy','Great Kills','Greenpoint','Greenwich Village','Hamilton Heights','Harlem',
  'Hell’s Kitchen','Highbridge','Howard Beach','Huguenot','Inwood','Jackson Heights','Jamaica','Kensington',
  'Kew Gardens','Kew Gardens Hills','Kingsbridge','Laurelton','Long Island City','Lower East Side','Manhattan Beach',
  'Marble Hill','Maspeth','Midtown','Midwood','Morningside Heights','Morris Park','Mott Haven','Murray Hill',
  'New Brighton','New Dorp','New Dorp Beach','Oakwood','Ozone Park','Park Slope','Parkchester','Pelham Bay',
  'Pelham Parkway','Port Richmond','Prince’s Bay','Prospect Heights','Prospect Lefferts Gardens',
  'Prospect Park South','Queens Village','Red Hook','Rego Park','Richmond Hill','Ridgewood','Riverdale',
  'Roosevelt Island','Rossville','Saint Albans','Sheepshead Bay','SoHo','Spuyten Duyvil','Stapleton',
  'Stuyvesant Heights','Sunnyside','Sunset Park','Tottenville','Tribeca','Union Square','Upper East Side',
  'Upper West Side','Van Nest','Wakefield','Washington Heights','West Brighton','West Village','Westerleigh',
  'Whitestone','Williamsburg','Windsor Terrace','Woodhaven','Woodlawn','Woodside',
];
const sf = [
  'Alamo Square','Anza Vista','Ashbury Heights','Balboa Park','Bayview','Bernal Heights','Castro',
  'Central Richmond','Central Sunset','Chinatown','Cole Valley','Corona Heights','Cow Hollow','Crocker-Amazon',
  'Diamond Heights','Dogpatch','Duboce Triangle','Eureka Valley','Excelsior','Financial District','Forest Hill',
  'Glen Park','Haight-Ashbury','Hayes Valley','Ingleside','Ingleside Terraces','Inner Richmond','Inner Sunset',
  'Japantown','Jordan Park','Lake Street','Laurel Heights','Lone Mountain','Lower Haight','Lower Pacific Heights',
  'Marina District','Merced Heights','Miraloma Park','Mission Bay','Mission District','Mission Dolores',
  'Mission Terrace','Monterey Heights','Nob Hill','Noe Valley','North Beach','North Panhandle','Oceanview',
  'Outer Mission','Outer Richmond','Outer Sunset','Pacific Heights','Parkside','Polk Gulch','Portola',
  'Potrero Hill','Presidio Heights','Richmond District','Russian Hill','Sea Cliff','Silver Terrace','SoMa',
  'South Beach','St. Francis Wood','St. Mary’s Park','Sunnyside','Sunset District','Telegraph Hill','Tenderloin',
  'Twin Peaks','Union Square','Visitacion Valley','West Portal','Western Addition','Westwood Highlands',
  'Westwood Park',
];
// Boston's official neighborhood list (City of Boston Natural Hazard Mitigation
// Plan, §3.3.3): https://www.boston.gov/sites/default/files/file/2021/12/Boston%20NHMP_2021-12-08_Combined_8.pdf#page=47
const boston = [
  'Allston','Back Bay','Bay Village','Beacon Hill','Brighton','Charlestown','Chinatown','Dorchester',
  'Downtown','East Boston','Fenway','Harbor Islands','Hyde Park','Jamaica Plain','Leather District',
  'Longwood Medical Area','Mattapan','Mission Hill','North End','Roslindale','Roxbury','South Boston',
  'South Boston Waterfront','South End','West End','West Roxbury',
];
// Chicago's 77 official community areas, plus named neighborhoods documented by
// the City's 14th District Council and Planning & Development. Generic feed
// labels such as “Northwest Side” and “Greater Chicago” are intentionally out.
// https://api.chicago.gov/filenet5/servlets/getDocumentContent?applicationId=CompleteStreets&documentId=%7BC0455FA1-0000-C51B-86C9-7AF4CA75D2F9%7D#page=25
// https://ccpsa.chicago.gov/district-council/14th-district-council/
const chicago = [
  'Albany Park','Archer Heights','Armour Square','Ashburn','Auburn Gresham','Austin','Avalon Park','Avondale',
  'Belmont Cragin','Beverly','Bridgeport','Brighton Park','Burnside','Calumet Heights','Chatham','Chicago Lawn',
  'Clearing','Douglas','Dunning','East Garfield Park','East Side','Edgewater','Edison Park','Englewood',
  'Forest Glen','Fuller Park','Gage Park','Garfield Ridge','Grand Boulevard','Greater Grand Crossing',
  'Hegewisch','Hermosa','Humboldt Park','Hyde Park','Irving Park','Jefferson Park','Kenwood','Lake View',
  'Lincoln Park','Lincoln Square','Logan Square','Loop','Lower West Side','McKinley Park','Montclare',
  'Morgan Park','Mount Greenwood','Near North Side','Near South Side','Near West Side','New City',
  'North Center','North Lawndale','North Park','Norwood Park','O’Hare','Oakland','Portage Park','Pullman',
  'Riverdale','Rogers Park','Roseland','South Chicago','South Deering','South Lawndale','South Shore',
  'Uptown','Washington Heights','Washington Park','West Elsdon','West Englewood','West Garfield Park',
  'West Lawn','West Pullman','West Ridge','West Town','Woodlawn',
  'Bucktown','East Village','River North','Ukrainian Village','Wicker Park',
];
const aliasesChicago = new Map([['lakeview','Lake View'],['the loop','Loop'],['ohare','O’Hare'],['ukranian village','Ukrainian Village']]);
function chicagoCityListing(h) {
  const split = fold(h.locality).split(',').map(p => p.trim());
  const state = fold(h.state || h.county);
  const localState = split.length > 1 ? split.at(-1) : '';
  const illinois = s => /^(?:il|illinois)$/.test(s);
  return split[0] === 'chicago' && (!state || illinois(state))
    && (!localState || illinois(localState)) && (illinois(state) || illinois(localState));
}
// Seattle SDOT Pedestrian Wayfinding Strategy, pp. 37–38, and OPCD
// Community Reporting Area snapshots for Beacon Hill / NewHolly. These are
// familiar named places, not a claim that informal neighborhood borders
// are official. Broad feed regions such as “North Central” are not labels.
// https://www.seattle.gov/documents/Departments/SDOT/UrbanDesignProgram/PedestrianWayfindingProgram/Wayfinding%20Strategy_July2019_SDOT%20Edit.pdf#page=37
// https://www.seattle.gov/documents/Departments/OPCD/Demographics/Snapshots/CRA/SouthBeaconHillNewHollySnapshotAccessibleVersion.pdf
const seattle = [
  'Admiral','Alki','Alki Point','Arbor Heights','Atlantic','Ballard','Beacon Hill','Belltown','Bitter Lake',
  'Blue Ridge','Broadview','Bryant','Capitol Hill','Cascade','Cedar Park','Central District','Chinatown',
  'Columbia City','Crown Hill','Delridge','Downtown','Dunlap','Eastlake','Fairmount Park','Fauntleroy',
  'First Hill','Fremont','Genesee','Georgetown','Green Lake','Greenwood','High Point','Highland Park','Holly Park',
  'Interbay','International District','Japantown','Junction','Lake City','Laurelhurst','Leschi','Lower Queen Anne',
  'Loyal Heights','Madison Park','Magnolia','Magnolia Bluff','Maple Leaf','Matthews Beach','Meadowbrook',
  'Montlake','Mount Baker','NewHolly','North Admiral','North Beacon Hill','North Beach','North Delridge',
  'Northgate','Olympic Hills','Othello','Phinney Ridge','Pinehurst','Pioneer Square','Queen Anne','Rainier Beach',
  'Rainier Valley','Rainier View','Rainier Vista','Ravenna','Roosevelt','Roxhill','Sand Point','Seward Park','SODO',
  'South Beacon Hill','South Delridge','South Lake Union','South Park','Sunset Hill','University District',
  'Uptown','Victory Heights','View Ridge','Wallingford','Wedgwood','West Seattle','Whittier Heights','Windermere',
];
const aliasesSeattle = new Map([
  ['greenlake','Green Lake'],['new holly','NewHolly'],['u district','University District'],
  ['university of washington district','University District'],['central area','Central District'],
  ['chinatown international district','International District'],
]);
function seattleCityListing(h) {
  const split = fold(h.locality).split(',').map(p => p.trim());
  const state = fold(h.state || h.county);
  const localState = split.length > 1 ? split.at(-1) : '';
  const washington = s => /^(?:wa|washington)$/.test(s);
  return split[0] === 'seattle' && (!state || washington(state))
    && (!localState || washington(localState)) && (washington(state) || washington(localState));
}
const aliasesBoston = new Map([
  ['fenway-kenmore','Fenway'],['fenway - kenmore','Fenway'],['fenway kenmore','Fenway'],
  ['southern mattapan','Mattapan'],
]);
// The Realtor feed uses the state in county for US listings. Neighborhood
// names can also occur in the postal locality. Never use the query/search
// area, proximity or a generic “Greater Boston” to establish city limits.
const bostonLocalities = new Set([
  'boston','allston','brighton','charlestown','dorchester','dorchester center','east boston','hyde park',
  'jamaica plain','mattapan','roslindale','roxbury','roxbury crossing','south boston','west roxbury',
]);
const mass = s => /^(?:ma|massachusetts)$/.test(fold(s));
const bostonLocality = h => fold(h.locality).split(',')[0].trim();
export function bostonCityListing(h) {
  const split = fold(h.locality).split(',').map(p => p.trim());
  const state = fold(h.state || h.county);
  const localState = split.length > 1 ? split.at(-1) : '';
  return bostonLocalities.has(bostonLocality(h))
    && (!state || mass(state))
    && (!localState || mass(localState) || (localState === 'boston' && mass(state)))
    && (mass(state) || mass(localState));
}
// The other two city rollouts use their existing source/eligibility rules.
export function cityMixLocality(c, h) {
  if (c === 'usc-boston') return bostonCityListing(h);
  if (c === 'usc-chicago') return chicagoCityListing(h);
  if (c === 'usc-seattle') return seattleCityListing(h);
  return true;
}
const aliasesNY = new Map([
  ['st albans','Saint Albans'], ['stuyvesant heights','Stuyvesant Heights'], ['south corona','Corona'],
  ['hells kitchen','Hell’s Kitchen'], ['princes bay','Prince’s Bay'], ['bed stuy','Bedford-Stuyvesant'],
]);
const aliasesSF = new Map([
  ['st marys park','St. Mary’s Park'], ['saint marys park','St. Mary’s Park'],
  ['saint francis wood','St. Francis Wood'], ['crocker amazon','Crocker-Amazon'],
  ['the castro','Castro'], ['the mission','Mission District'], ['the marina','Marina District'],
  ['south of market','SoMa'], ['ocean view','Oceanview'],
]);

function cityNeighborhoodDict(c) {
  const [names, aliases] = c === 'usc-seattle' ? [seattle, aliasesSeattle] : c === 'usc-chicago' ? [chicago, aliasesChicago] : c === 'usc-boston' ? [boston, aliasesBoston] : c === 'usc-sf' ? [sf, aliasesSF] : [nyc, aliasesNY];
  return new Map([...names.map(x => [fold(x), x]), ...aliases]);
}
const maps = new Map(MIX_CITIES.map(c => [c,cityNeighborhoodDict(c)]));
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const localityKeys = new Set(['manhattan','new york','bronx','brooklyn','queens','staten island']);
const boros = new Map([['new york','Manhattan'],['manhattan','Manhattan'],['bronx','Bronx'],['brooklyn','Brooklyn'],['queens','Queens'],['staten island','Staten Island']]);
export function namedCityNeighborhood(c, h) {
  const dict = maps.get(c);
  if (!dict || !cityMixLocality(c,h)) return '';
  const src = fold(strip(h.text).slice(0, 550));
  // An explicit location outranks the scraped feed label. Mere proximity
  // ("minutes from", "near", "overlooking") does not assert a neighborhood.
  for (const [k,v] of [...dict].sort((a,b) => b[0].length - a[0].length)) {
    const m = esc(k);
    if (new RegExp(`(?:\\b(?:nestled|situated|located|set|positioned|tucked|right) in (?:the )?|\\bin (?:the )?heart of (?:the )?)${m}(?![\\w'-])`).test(src)
      || new RegExp(`\\bin (?:the )?(?:(?:desirable|historic|sought[- ]after|vibrant|charming|coveted) )?${m} (?:neighborhood|district)\\b`).test(src)) return v;
  }
  const hood = dict.get(fold(h.hood)) || '';
  if (hood) return hood;
  // In NYC the mailing city itself is sometimes the neighborhood (e.g. Bayside).
  // In SF it is just the city, never the neighborhood.
  if (c === 'usc-boston') {
    const place = bostonLocality(h).replace(/ center$| crossing$/, '');
    return dict.get(place) || '';
  }
  return c === 'usc-nyc' ? (dict.get(fold(h.locality)) || '') : '';
}

export function cityArea(c, h) {
  const neighborhood = namedCityNeighborhood(c, h);
  if (c === 'usc-seattle') return { neighborhood, area: cityMixLocality(c,h) ? (neighborhood ? `${neighborhood}, Seattle, WA` : 'Seattle, WA') : '' };
  if (c === 'usc-chicago') return { neighborhood, area: cityMixLocality(c,h) ? (neighborhood ? `${neighborhood}, Chicago, IL` : 'Chicago, IL') : '' };
  if (c === 'usc-boston') return { neighborhood, area: cityMixLocality(c,h) ? (neighborhood ? `${neighborhood}, Boston, MA` : 'Boston, MA') : '' };
  const boro = boros.get(fold(h.locality)) || boros.get(fold(String(h.search || '').split(',')[0]));
  const city = c === 'usc-sf' ? 'San Francisco, CA' : (boro ? `${boro}, NY` : 'New York, NY');
  return { neighborhood, area: neighborhood ? `${neighborhood}, ${city}` : city };
}

export function chooseCityCandidates(c, pool, { random, rounds, lowBand, highBand }) {
  // Resolve once per candidate. Candidate failures shouldn't silently count
  // towards diversity; priority is recalculated from successfully picked homes.
  const items = pool.filter(h => cityMixLocality(c,h)).map(h => {
    const propertyType = classifyCityHome(h);
    const { neighborhood, area } = cityArea(c, h);
    const region = c === 'usc-nyc' ? area.split(',').slice(-2).join(',').trim() : ({'usc-boston':'Boston','usc-chicago':'Chicago','usc-seattle':'Seattle'}[c] || 'San Francisco');
    return { h, propertyType, neighborhood, area, region, nonce: random() };
  }).filter(x => x.propertyType);
  return {
    items,
    rank(got, attempted) {
      const hasType = t => got.some(x => x.propertyType === t);
      const nUnit = got.filter(x => unitType(x.propertyType)).length;
      const nHouse = got.filter(x => x.propertyType === 'house').length;
      const neighborhoods = new Set(got.map(x => x.neighborhood).filter(Boolean));
      const hasLow = lowBand && got.some(x => x.h.price < lowBand);
      const hasHigh = highBand && got.some(x => x.h.price > highBand);
      const score = x => {
        let v = x.neighborhood ? (neighborhoods.has(x.neighborhood) ? -260 : 260) : -160;
        if (!hasType(x.propertyType)) v += 110;
        if (unitType(x.propertyType) && nUnit < 2) v += 350;
        if (!hasType('house') && x.propertyType === 'house') v += 130;
        if (['townhouse','multi-family'].includes(x.propertyType) && !got.some(y => ['townhouse','multi-family'].includes(y.propertyType))) v += 170;
        if (nHouse >= Math.max(2,rounds - 3) && x.propertyType === 'house') v -= 120;
        if (nUnit >= 3 && unitType(x.propertyType)) v -= 215;
        if (lowBand && !hasLow && x.h.price < lowBand) v += 100;
        if (highBand && !hasHigh && x.h.price > highBand) v += 100;
        if (c === 'usc-nyc' && !got.some(y => y.region === x.region)) v += 80;
        return v;
      };
      return items.filter(x => !attempted.has(x.h.id)).sort((a,b) => score(b) - score(a) || a.nonce - b.nonce);
    },
  };
}

export const reviewPath = (c, p) => cityMixEnabled(c) && typeof p === 'string'
  && p.startsWith(`img/${c}/`)
  && /^(?:reviewed\/)?[a-zA-Z0-9][a-zA-Z0-9_-]*\.(?:jpg|jpeg|webp|png)$/.test(p.slice(`img/${c}/`.length));
const interior = new Set(['living-room','kitchen','dining-room','bedroom']);
const support = new Set(['living-room','kitchen','dining-room','bedroom','exterior','private-outdoor']);
export function reviewedUnitGallery(c, h, manifest) {
  if (!cityMixEnabled(c) || !cityMixLocality(c,h) || !unitType(classifyCityHome(h)) || !Object.hasOwn(manifest || {}, String(h.id))) return null;
  const entry = manifest[h.id];
  if (!entry || entry.sourceUrl !== h.url || !Array.isArray(entry.photos) || entry.photos.length !== 3) return null;
  const [lead, second] = entry.photos;
  if (!['living-room','kitchen','dining-room'].includes(lead?.kind) || !interior.has(second?.kind) || second.kind === lead.kind) return null;
  if (!entry.photos.every(x => reviewPath(c, x?.path) && support.has(x?.kind))) return null;
  if (new Set(entry.photos.map(x => x.path.toLowerCase())).size !== 3) return null;
  return entry.photos.map(x => x.path);
}

// Compare content after decoding and normalizing rather than just URLs/file
// bytes: the same picture saved as a different JPEG is still the same photo.
export function distinctNormalized(buffers, minimumDistance = 11) {
  if (buffers.length !== 3 || !buffers.every(b => b?.length === 256)) return false;
  const distance = (a,b) => a.reduce((n,x,i) => n + Math.abs(x-b[i]),0)/a.length;
  return buffers.every((a,i) => buffers.slice(i+1).every(b => distance(a,b) >= minimumDistance));
}
