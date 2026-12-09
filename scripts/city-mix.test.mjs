import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityMixEnabled, classifyCityHome, cityArea, chooseCityCandidates, reviewedUnitGallery, distinctNormalized } from './city-mix.mjs';

test('NYC/SF are the only enrolled games', () => {
  for (const value of ['usc-nyc','usc-sf']) assert.equal(cityMixEnabled(value), true);
  for (const value of ['ie','ier','uk','ukr','us','usc-boston','usc-chicago','usc-seattle',undefined]) assert.equal(cityMixEnabled(value), false);
});

test('listing type, confident override and no guessing', () => {
  assert.equal(classifyCityHome({ type:'condos',text:'Renovated 7th floor home.' }), 'condo');
  assert.equal(classifyCityHome({ type:'coop',text:'This corner unit has a courtyard.' }), 'co-op');
  assert.equal(classifyCityHome({ type:'single_family',text:"One of 8 beautifully renovated TIC's in a fantastic Inner Richmond neighborhood." }), 'tic');
  assert.equal(classifyCityHome({ type:'single family',titleRaw:'A Brooklyn townhouse' }), 'townhouse');
  assert.equal(classifyCityHome({ type:'single family',text:'This quiet home is near a new condominium and you can convert the garage.' }), 'house');
  assert.equal(classifyCityHome({ type:'duplex_triplex' }), 'multi-family');
  assert.equal(classifyCityHome({ type:'apartments' }), 'apartment');
  assert.equal(classifyCityHome({ type:'unknown',text:'Welcome to our listing.' }), null);
});

test('uses explicit neighborhoods and avoids fabricated or broad fallback labels', () => {
  assert.deepEqual(cityArea('usc-sf',{ hood:'Southwest San Francisco', locality:'San Francisco', text:'Located in the desirable Corona Heights neighborhood with views.' }),
    { neighborhood:'Corona Heights', area:'Corona Heights, San Francisco, CA' });
  assert.deepEqual(cityArea('usc-sf',{ hood:'Syndicates', locality:'San Francisco', text:'Minutes from Glen Park.' }),
    { neighborhood:'', area:'San Francisco, CA' });
  assert.deepEqual(cityArea('usc-nyc',{ hood:'West Bronx', locality:'Bronx', text:'This home is nestled in Spuyten Duyvil.' }),
    { neighborhood:'Spuyten Duyvil', area:'Spuyten Duyvil, Bronx, NY' });
  assert.deepEqual(cityArea('usc-nyc',{ hood:'Southwestern Brooklyn', locality:'Brooklyn' }),
    { neighborhood:'', area:'Brooklyn, NY' });
  assert.deepEqual(cityArea('usc-nyc',{ locality:'Bayside', search:'Queens, NY' }),
    { neighborhood:'Bayside', area:'Bayside, Queens, NY' });
});

test('rank an actually available mix; failing images do not fill unit slots', () => {
  const mk = (id, type, hood, price) => ({ id, type, hood, price, locality:'San Francisco' });
  const candidates = [
    mk('condo-1','condos','Hayes Valley',700000), mk('condo-2','condos','Lake Street',500000),
    mk('condo-broken','condos','Chinatown',450000), mk('townhouse','townhomes','Mission Dolores',920000),
    mk('house-1','single family','Outer Sunset',1250000), mk('house-2','single family','Corona Heights',2500000),
    mk('house-3','single family','Miraloma Park',870000), mk('house-4','single family','Potrero Hill',1300000),
    mk('house-5','single family','Potrero Hill',1600000),
  ];
  const c = chooseCityCandidates('usc-sf', candidates, { random:() => .5, rounds:7, lowBand:490000, highBand:1800000 });
  const attempted = new Set(['condo-broken']), got = [];
  while (got.length < 7) { const g = c.rank(got,attempted)[0]; attempted.add(g.h.id); got.push(g); }
  assert.equal(got.filter(r => r.propertyType === 'condo').length,2);
  assert.equal(got.filter(r => r.propertyType === 'townhouse').length,1);
  assert.equal(got.filter(r => r.propertyType === 'house').length,4);
  assert.equal(new Set(got.map(r => r.neighborhood)).size,7);
  assert.ok(!got.some(r => r.h.id === 'condo-broken'));
});

test('unit gallery requires same listing, reviewed local paths, and distinct useful interiors', () => {
  const c = 'usc-nyc', h = { id:'1', type:'condos', url:'https://example.com/property/1' };
  const photos = [
    { path:'img/usc-nyc/reviewed/1-living.jpg', kind:'living-room' },
    { path:'img/usc-nyc/reviewed/1-kitchen.jpg', kind:'kitchen' },
    { path:'img/usc-nyc/reviewed/1-patio.jpg', kind:'private-outdoor' },
  ];
  const data = (p, sourceUrl = h.url) => ({ 1:{ sourceUrl, photos:p } });
  assert.deepEqual(reviewedUnitGallery(c,h,data(photos)), photos.map(p => p.path));
  assert.equal(reviewedUnitGallery(c,h,{}),null);
  assert.equal(reviewedUnitGallery(c,h,data(photos,'https://example.com/property/2')),null);
  assert.equal(reviewedUnitGallery(c,h,data([photos[0],photos[1],photos[1]])),null);
  assert.equal(reviewedUnitGallery(c,h,data([photos[2],photos[0],photos[1]])),null);
  assert.equal(reviewedUnitGallery(c,h,data([photos[0],photos[2],photos[1]])),null);
  assert.equal(reviewedUnitGallery(c,h,data([photos[0],photos[1],{...photos[2],path:'img/usc-nyc/../private.jpg'}])),null);
  assert.equal(reviewedUnitGallery(c,h,data([photos[0],photos[1],{...photos[2],path:'https://example.com/p.jpg'}])),null);
  assert.equal(reviewedUnitGallery('usc-chicago',h,data(photos)),null);
});

test('perceptually near-identical or invalid decoded data fails', () => {
  const x = n => Buffer.alloc(256,n);
  assert.equal(distinctNormalized([x(1),x(150),x(230)]),true);
  assert.equal(distinctNormalized([x(1),x(2),x(230)]),false);
  assert.equal(distinctNormalized([x(1),x(150),Buffer.alloc(64)]),false);
});
