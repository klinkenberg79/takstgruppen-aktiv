-- =====================================================================
-- Takstgruppen Aktiv: testoppsett for STAGING og automatiske tester.
--
-- Kjøres av GitHub mot staging-databasen og mot en lokal testdatabase.
-- Skal ALDRI kjøres mot den ekte databasen (arbeidsflytene stopper det).
-- Rører bare testbrukere på @test.takstgruppen.as.
--
-- Kjøres to ganger: før testbrukerne lages (tilgang og aksjon) og etter
-- (admin-rettighet, eksempeldata). Trygt å kjøre så ofte man vil.
-- =====================================================================

-- 1) Tilgang for testbrukere. Domenet finnes ikke, så ingen e-post kan
--    havne hos noen.
insert into public.tillatte_domener (domene, type, firma)
values ('test.takstgruppen.as', 'ansatt', 'Takstgruppen (test)')
on conflict (domene) do nothing;

insert into public.tillatte_eposter (epost, type, navn, firma)
values ('test.partner@test.takstgruppen.as', 'ekstern', 'Test Partner', 'Testpartner AS'),
       ('slett.meg@test.takstgruppen.as', 'ekstern', 'Slett Meg', 'Testpartner AS')
on conflict (epost) do update set type = excluded.type, navn = excluded.navn, firma = excluded.firma;

-- 2) En aksjon som alltid pågår: startet for 3 dager siden (så lagbytte
--    er åpent) og varer i 5 uker til. Datoene flyttes hver gang.
update public.aksjoner
   set startdato = (now() at time zone 'Europe/Oslo')::date - 3,
       sluttdato = (now() at time zone 'Europe/Oslo')::date + 35
 where navn = 'Testaksjon (staging)';

insert into public.aksjoner (navn, startdato, sluttdato)
select 'Testaksjon (staging)',
       (now() at time zone 'Europe/Oslo')::date - 3,
       (now() at time zone 'Europe/Oslo')::date + 35
where not exists (select 1 from public.aksjoner where navn = 'Testaksjon (staging)');

-- Rester etter testen som oppretter, endrer og sletter en aksjon.
delete from public.aksjoner where navn like 'Prøveaksjon%';

-- Rester etter testen av oppslagstavla.
delete from public.oppslag where tittel like 'Prøveoppslag%';

-- 3) Nullstill testbrukernes data, så hver testkjøring starter likt.
delete from public.lag
 where opprettet_av in (select id from public.deltakere where epost like '%@test.takstgruppen.as');
delete from public.lagmedlemmer
 where deltaker_id in (select id from public.deltakere where epost like '%@test.takstgruppen.as');
delete from public.aksjonsdeltakere
 where deltaker_id in (select id from public.deltakere where epost like '%@test.takstgruppen.as');
delete from public.aktiviteter
 where deltaker_id in (select id from public.deltakere where epost like '%@test.takstgruppen.as');
delete from public.tillatte_eposter
 where epost like '%@ny-partner.test.takstgruppen.as';

-- 4) Navn og roller.
update public.deltakere d
   set navn = v.navn, er_admin = v.admin, kjonn = v.kjonn, skjult_i_lister = false
  from (values
    ('test.ansatt@test.takstgruppen.as',  'Test Ansatt',  false, null),
    ('test.admin@test.takstgruppen.as',   'Test Admin',   true,  null),
    ('test.moderator@test.takstgruppen.as', 'Test Moderator', false, null),
    ('test.partner@test.takstgruppen.as', 'Test Partner', false, null),
    ('kari.kollega@test.takstgruppen.as', 'Kari Kollega', false, 'kvinne'),
    ('per.kollega@test.takstgruppen.as',  'Per Kollega',  false, 'mann'),
    ('siri.kollega@test.takstgruppen.as', 'Siri Kollega', false, 'kvinne')
  ) v(epost, navn, admin, kjonn)
 where d.epost = v.epost;

-- Moderator: bare test.moderator.
update public.deltakere
   set er_moderator = (epost = 'test.moderator@test.takstgruppen.as')
 where epost like '%@test.takstgruppen.as';

-- Intern og ekstern: Kari og Per er interne, partneren er ekstern, og
-- resten er ikke valgt ennå.
update public.deltakere
   set tilknytning = case
         when epost in ('kari.kollega@test.takstgruppen.as', 'per.kollega@test.takstgruppen.as') then 'intern'
         when epost = 'test.partner@test.takstgruppen.as' then 'ekstern' end
 where epost like '%@test.takstgruppen.as';

-- 5) Eksempeldata, så listene og lagkonkurransen ikke er tomme:
--    tre kolleger på laget «Testlaget» med noen økter de siste dagene.
insert into public.lag (aksjon_id, navn, opprettet_av)
select k.id, 'Testlaget', d.id
  from public.aksjoner k, public.deltakere d
 where k.navn = 'Testaksjon (staging)' and d.epost = 'kari.kollega@test.takstgruppen.as'
on conflict (aksjon_id, navn) do nothing;

-- Et tomt lag som admin-testen flytter folk inn i og ut av.
insert into public.lag (aksjon_id, navn, opprettet_av)
select k.id, 'Flyttelaget', d.id
  from public.aksjoner k, public.deltakere d
 where k.navn = 'Testaksjon (staging)' and d.epost = 'test.admin@test.takstgruppen.as'
on conflict (aksjon_id, navn) do nothing;

insert into public.lagmedlemmer (aksjon_id, deltaker_id, lag_id)
select l.aksjon_id, d.id, l.id
  from public.lag l
  join public.aksjoner k on k.id = l.aksjon_id and k.navn = 'Testaksjon (staging)'
  join public.deltakere d on d.epost in ('kari.kollega@test.takstgruppen.as',
                                         'per.kollega@test.takstgruppen.as',
                                         'siri.kollega@test.takstgruppen.as')
 where l.navn = 'Testlaget'
on conflict do nothing;

insert into public.aktiviteter (deltaker_id, kilde, type_kode, start, varighet_min, distanse_km, aktiv_reisevei, sammen)
select d.id, 'manuell', v.type, ((now() at time zone 'Europe/Oslo')::date - v.dager_siden + time '07:30') at time zone 'Europe/Oslo',
       v.min, v.km, v.rv, v.sm
  from (values
    ('kari.kollega@test.takstgruppen.as', 'sykkel',  1,  45, 14.0, true,  false),
    ('kari.kollega@test.takstgruppen.as', 'yoga',    2,  60, null, false, true),
    ('kari.kollega@test.takstgruppen.as', 'lop',     3,  35,  6.2, false, false),
    ('per.kollega@test.takstgruppen.as',  'gatur',   1,  30,  2.8, true,  true),
    ('per.kollega@test.takstgruppen.as',  'styrke',  2,  50, null, false, false),
    ('siri.kollega@test.takstgruppen.as', 'ski',     1,  95, 18.5, false, true),
    ('siri.kollega@test.takstgruppen.as', 'golf',    3, 120,  6.0, false, true)
  ) v(epost, type, dager_siden, min, km, rv, sm)
  join public.deltakere d on d.epost = v.epost;

-- 6) Feeden: en beskrivelse, et heiarop og en kommentar på Karis sykkeltur.
--    (Heiarop og kommentarer forsvinner med øktene i punkt 3.)
update public.aktiviteter a
   set notat = 'Sykla til jobben i regnværet'
  from public.deltakere d
 where d.id = a.deltaker_id and d.epost = 'kari.kollega@test.takstgruppen.as' and a.type_kode = 'sykkel';

insert into public.heiarop (aktivitet_id, deltaker_id)
select a.id, p.id
  from public.aktiviteter a
  join public.deltakere k on k.id = a.deltaker_id and k.epost = 'kari.kollega@test.takstgruppen.as'
  join public.deltakere p on p.epost = 'per.kollega@test.takstgruppen.as'
 where a.type_kode = 'sykkel'
on conflict do nothing;

insert into public.kommentarer (aktivitet_id, deltaker_id, tekst)
select a.id, s.id, 'Sterkt, Kari!'
  from public.aktiviteter a
  join public.deltakere k on k.id = a.deltaker_id and k.epost = 'kari.kollega@test.takstgruppen.as'
  join public.deltakere s on s.epost = 'siri.kollega@test.takstgruppen.as'
 where a.type_kode = 'sykkel';
