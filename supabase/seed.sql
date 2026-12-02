-- =====================================================================
-- Takstgruppen Aktiv: startdata
-- Kjøres etter grunnskjemaet. Kan kjøres flere ganger.
-- =====================================================================

-- 1) Firmadomenet. BYTT til riktig domene før du kjører!
insert into public.tillatte_domener (domene, type, firma) values
  ('takstgruppen.as', 'ansatt', 'Takstgruppen')
on conflict (domene) do nothing;

-- Eksterne partnere legges inn én og én, for eksempel:
-- insert into public.tillatte_eposter (epost, navn, firma)
-- values ('ola@partner.no', 'Ola Nordmann', 'Partner AS');

-- 2) Aktivitetstyper med Strava-mapping
insert into public.aktivitetstyper (kode, navn, gruppe, strava_typer, km_kategori, maks_kmt, sortering) values
  ('gatur',     'Gåtur',        'utholdenhet',  '{Walk,Wheelchair}',                                         'fots',   10,  10),
  ('lop',       'Løp',          'utholdenhet',  '{Run,TrailRun,VirtualRun}',                                 'fots',   25,  20),
  ('sykkel',    'Sykkel',       'utholdenhet',  '{Ride,MountainBikeRide,GravelRide,VirtualRide,Handcycle,Velomobile}', 'sykkel', 60, 30),
  ('elsykkel',  'El-sykkel',    'utholdenhet',  '{EBikeRide,EMountainBikeRide}',                             'sykkel', 50,  40),
  ('svomming',  'Svømming',     'utholdenhet',  '{Swim}',                                                    null,      8,  50),
  ('ski',       'Ski',          'utholdenhet',  '{NordicSki,BackcountrySki,RollerSki,Snowshoe}',             'ski',    40,  60),
  ('alpint',    'Alpint/brett', 'friluft',      '{AlpineSki,Snowboard}',                                     null,   null,  65),
  ('styrke',    'Styrke',       'styrke',       '{WeightTraining,Crossfit,HighIntensityIntervalTraining,Workout,Elliptical,StairStepper,RockClimbing}', null, null, 70),
  ('yoga',      'Yoga/tøying',  'bevegelighet', '{Yoga,Pilates}',                                            null,   null,  80),
  ('ballspill', 'Ballspill',    'lagidrett',    '{Soccer,Basketball,Volleyball,Tennis,Squash,Badminton,Pickleball,Padel,TableTennis,Racquetball}', null, null, 90),
  ('dans',      'Dans',         'bevegelighet', '{Dance}',                                                   null,   null, 100),
  ('padling',   'Padling',      'friluft',      '{Kayaking,Canoeing,StandUpPaddling,Rowing,VirtualRow,Surfing,Kitesurf,Windsurf,Sail}', null, 20, 110),
  ('golf',      'Golf',         'friluft',      '{Golf}',                                                    null,      8, 115),
  ('fjelltur',  'Fjelltur',     'friluft',      '{Hike}',                                                    'fots',   12, 120),
  ('annet',     'Annet',        'friluft',      '{IceSkate,InlineSkate,Skateboard}',                         null,   null, 999)
on conflict (kode) do update set
  navn = excluded.navn, gruppe = excluded.gruppe, strava_typer = excluded.strava_typer,
  km_kategori = excluded.km_kategori, maks_kmt = excluded.maks_kmt, sortering = excluded.sortering;

-- 3) Merker (regel tolkes av appen; ingen poeng)
insert into public.merker (kode, navn, periode, regel, nivaer, beskrivelse) values
  ('pa_farten',       'På farten',        'uke',    '{"tell": "aktiv_reisevei"}',              '{"solv": 3, "gull": 5}',   'Aktive reiseveier i uka'),
  ('i_godt_selskap',  'I godt selskap',   'uke',    '{"tell": "sammen"}',                      '{"solv": 2, "gull": 4}',   '«Sammen»-økter i uka'),
  ('sterk_uke',       'Sterk uke',        'uke',    '{"tell": "okter", "gruppe": "styrke"}',   '{"solv": 2, "gull": 3}',   'Styrkeøkter i uka'),
  ('allsidig',        'Allsidig',         'uke',    '{"tell": "ulike_typer"}',                 '{"solv": 3, "gull": 5}',   'Ulike aktivitetstyper i uka'),
  ('full_uke',        'Full uke',         'uke',    '{"tell": "dager_med_poeng"}',             '{"solv": 5, "gull": 7}',   'Dager med poeng i uka'),
  ('aksjonsfullforer','Aksjonsfullfører', 'aksjon', '{"tell": "andel_dager_med_poeng"}',       '{"solv": 0.5, "gull": 0.8}','Andel av aksjonsdagene med poeng'),
  ('temadag',         'Temadag',          'dag',    '{"tell": "temadag"}',                     '{"gull": 1}',              'Dagens utfordring, settes av admin')
on conflict (kode) do nothing;

-- 4) Aksjoner 2027 (6 uker, mandag til søndag)
insert into public.aksjoner (navn, startdato, sluttdato)
select * from (values
  ('Våraksjonen 2027',  date '2027-04-12', date '2027-05-23'),
  ('Høstaksjonen 2027', date '2027-09-13', date '2027-10-24')
) v(navn, startdato, sluttdato)
where not exists (select 1 from public.aksjoner a where a.navn = v.navn);
