import type {
  EigenheimAblesung,
  EigenheimZaehler,
  ImmoDataState,
  Stromzaehler,
  ZaehlerAblesung,
} from '../types/immo';

/**
 * 3-Wege-ID-Merge für eine Array-Collection:
 * - Alle lokalen Einträge bleiben erhalten (inkl. lokaler Änderungen).
 * - Einträge, die NUR im Remote-Stand vorkommen:
 *   - Waren sie bereits im letzten bekannten Basis-Stand (`base`), wurden sie lokal gelöscht -> nicht wiederherstellen.
 *   - Waren sie NICHT im Basis-Stand, wurden sie auf einem anderen Gerät (z.B. Handy) neu angelegt -> übernehmen!
 */
function mergeCollectionById<T>(
  base: T[] | undefined,
  local: T[],
  remote: T[],
  getId: (item: T) => string,
  mergeItem?: (localItem: T, remoteItem: T) => T
): T[] {
  const baseIds = new Set((base || []).map(getId));
  const localMap = new Map<string, T>();
  for (const item of local) {
    localMap.set(getId(item), item);
  }

  const remoteMap = new Map<string, T>();
  for (const item of remote) {
    remoteMap.set(getId(item), item);
  }

  const result: T[] = [];
  const seen = new Set<string>();

  // 1) Alle lokalen Einträge (bei Bedarf mit Remote-Historie zusammengeführt)
  for (const lItem of local) {
    const id = getId(lItem);
    seen.add(id);
    const rItem = remoteMap.get(id);
    if (rItem && mergeItem) {
      result.push(mergeItem(lItem, rItem));
    } else {
      result.push(lItem);
    }
  }

  // 2) Neue Remote-Einträge vom anderen Gerät übernehmen (sofern nicht lokal gelöscht)
  for (const rItem of remote) {
    const id = getId(rItem);
    if (seen.has(id)) continue;
    if (baseIds.has(id)) {
      // Lokal bewusst gelöscht -> nicht wiederherstellen
      continue;
    }
    seen.add(id);
    result.push(rItem);
  }

  return result;
}

function mergeZaehlerHistorie(
  localHist: ZaehlerAblesung[],
  remoteHist: ZaehlerAblesung[]
): ZaehlerAblesung[] {
  const keyOf = (h: ZaehlerAblesung) =>
    `${h.datum}|${h.stand_ht ?? ''}|${h.stand_nt ?? ''}|${h.stand_gesamt ?? ''}|${h.dokument_id ?? ''}`;
  const map = new Map<string, ZaehlerAblesung>();
  for (const h of remoteHist || []) map.set(keyOf(h), h);
  for (const h of localHist || []) map.set(keyOf(h), h);
  return Array.from(map.values()).sort((a, b) => a.datum.localeCompare(b.datum));
}

function mergeEigenheimHistorie(
  localHist: EigenheimAblesung[],
  remoteHist: EigenheimAblesung[]
): EigenheimAblesung[] {
  const keyOf = (h: EigenheimAblesung) =>
    `${h.datum}|${h.wert}|${h.wert_neben ?? ''}|${h.dokument_id ?? ''}`;
  const map = new Map<string, EigenheimAblesung>();
  for (const h of remoteHist || []) map.set(keyOf(h), h);
  for (const h of localHist || []) map.set(keyOf(h), h);
  return Array.from(map.values()).sort((a, b) => a.datum.localeCompare(b.datum));
}

function mergeStromzaehlerItem(local: Stromzaehler, remote: Stromzaehler): Stromzaehler {
  const mergedHist = mergeZaehlerHistorie(local.historie, remote.historie);
  // Neueres Ablesedatum gewinnt bei den aktuellen Ständen
  const remoteNewer =
    typeof remote.ablesedatum === 'string' &&
    remote.ablesedatum.length > 0 &&
    (!local.ablesedatum || remote.ablesedatum > local.ablesedatum);
  if (remoteNewer) {
    return {
      ...local,
      letzter_stand_ht: remote.letzter_stand_ht ?? local.letzter_stand_ht,
      letzter_stand_nt: remote.letzter_stand_nt ?? local.letzter_stand_nt,
      letzter_stand_gesamt: remote.letzter_stand_gesamt ?? local.letzter_stand_gesamt,
      ablesedatum: remote.ablesedatum,
      dokument_id: remote.dokument_id || local.dokument_id,
      historie: mergedHist,
    };
  }
  return {
    ...local,
    historie: mergedHist,
  };
}

function mergeEigenheimZaehlerItem(
  local: EigenheimZaehler,
  remote: EigenheimZaehler
): EigenheimZaehler {
  const mergedHist = mergeEigenheimHistorie(local.historie, remote.historie);
  const remoteNewer =
    typeof remote.ablesedatum === 'string' &&
    remote.ablesedatum.length > 0 &&
    (!local.ablesedatum || remote.ablesedatum > local.ablesedatum);

  const mergedBetankungen =
    local.betankungen || remote.betankungen
      ? mergeCollectionById(
          undefined,
          local.betankungen || [],
          remote.betankungen || [],
          (b) => b.id
        )
      : undefined;

  const mergedKalib =
    local.kalibrierpunkte || remote.kalibrierpunkte
      ? mergeCollectionById(
          undefined,
          local.kalibrierpunkte || [],
          remote.kalibrierpunkte || [],
          (k) => k.id
        )
      : undefined;

  if (remoteNewer) {
    return {
      ...local,
      aktueller_stand: remote.aktueller_stand,
      aktueller_nebenwert: remote.aktueller_nebenwert ?? local.aktueller_nebenwert,
      aktueller_skala_cm: remote.aktueller_skala_cm ?? local.aktueller_skala_cm,
      ablesedatum: remote.ablesedatum,
      historie: mergedHist,
      betankungen: mergedBetankungen,
      kalibrierpunkte: mergedKalib,
    };
  }

  return {
    ...local,
    historie: mergedHist,
    betankungen: mergedBetankungen,
    kalibrierpunkte: mergedKalib,
  };
}

/**
 * Führt lokalen und Remote-Stand konfliktfrei anhand der eindeutigen IDs zusammen,
 * damit Handy und Mac sich bei paralleler oder Offline-Nutzung nicht gegenseitig überschreiben.
 */
export function mergeImmoStates(
  base: ImmoDataState | null,
  local: ImmoDataState,
  remote: ImmoDataState
): ImmoDataState {
  return {
    eigentuemer: mergeCollectionById(
      base?.eigentuemer,
      local.eigentuemer || [],
      remote.eigentuemer || [],
      (x) => x.eigentuemer_id
    ),
    wohnungen: mergeCollectionById(base?.wohnungen, local.wohnungen, remote.wohnungen, (x) => x.wohnung_id),
    mieter: mergeCollectionById(
      base?.mieter,
      local.mieter,
      remote.mieter,
      (x) => x.mieter_id,
      (l, r) => ({
        ...l,
        aenderungen:
          l.aenderungen || r.aenderungen
            ? mergeCollectionById(
                undefined,
                l.aenderungen || [],
                r.aenderungen || [],
                (a) => a.id
              )
            : undefined,
      })
    ),
    kontakte: mergeCollectionById(base?.kontakte, local.kontakte, remote.kontakte, (x) => x.kontakt_id),
    aktivitaeten: mergeCollectionById(
      base?.aktivitaeten,
      local.aktivitaeten,
      remote.aktivitaeten,
      (x) => x.aktivitaet_id
    ),
    dokumente: mergeCollectionById(base?.dokumente, local.dokumente, remote.dokumente, (x) => x.dokument_id),
    stromzaehler: mergeCollectionById(
      base?.stromzaehler,
      local.stromzaehler,
      remote.stromzaehler,
      (x) => x.zaehler_id,
      mergeStromzaehlerItem
    ),
    nk_abrechnungen: mergeCollectionById(
      base?.nk_abrechnungen,
      local.nk_abrechnungen,
      remote.nk_abrechnungen,
      (x) => x.nk_id
    ),
    steuer_belege: mergeCollectionById(
      base?.steuer_belege,
      local.steuer_belege,
      remote.steuer_belege,
      (x) => x.beleg_id
    ),
    eigenheim_zaehler: mergeCollectionById(
      base?.eigenheim_zaehler,
      local.eigenheim_zaehler,
      remote.eigenheim_zaehler,
      (x) => x.id,
      mergeEigenheimZaehlerItem
    ),
    eigenheim_steuer: mergeCollectionById(
      base?.eigenheim_steuer,
      local.eigenheim_steuer,
      remote.eigenheim_steuer,
      (x) => x.beleg_id
    ),
    email_posteingang: mergeCollectionById(
      base?.email_posteingang,
      local.email_posteingang,
      remote.email_posteingang,
      (x) => x.mail_id
    ),
    ki_regeln: mergeCollectionById(base?.ki_regeln, local.ki_regeln, remote.ki_regeln, (x) => x.regel_id),
    fristen: mergeCollectionById(base?.fristen, local.fristen, remote.fristen, (x) => x.frist_id),
    ki_protokoll: mergeCollectionById(
      base?.ki_protokoll,
      local.ki_protokoll,
      remote.ki_protokoll,
      (x) => x.protokoll_id
    )
      .sort((a, b) => b.zeitstempel.localeCompare(a.zeitstempel))
      .slice(0, 120),
  };
}
