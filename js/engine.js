// Motor de regras do campeonato — funções puras (sem tocar em DOM/localStorage).
// Espelha regras-campeonato-fifa.md.

export const POINTS = {
  winNormal: 3,
  winPens: 2,
  losePens: 1,
  loseNormal: 0,
};

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function isPowerOfTwo(n) {
  return n >= 2 && (n & (n - 1)) === 0;
}

// ---------- Pontuação de uma partida ----------
// match: { score1, score2, hasPens, pen1, pen2 }
// Retorna { winnerSide: 1|2|null, pts1, pts2 }
export function matchPoints(match) {
  const { score1, score2, hasPens, pen1, pen2 } = match;
  if (score1 !== score2) {
    return score1 > score2
      ? { winnerSide: 1, pts1: POINTS.winNormal, pts2: POINTS.loseNormal }
      : { winnerSide: 2, pts1: POINTS.loseNormal, pts2: POINTS.winNormal };
  }
  // empate no tempo normal -> precisa de pênaltis
  if (!hasPens || pen1 == null || pen2 == null || pen1 === pen2) {
    return { winnerSide: null, pts1: 0, pts2: 0 }; // partida incompleta
  }
  return pen1 > pen2
    ? { winnerSide: 1, pts1: POINTS.winPens, pts2: POINTS.losePens }
    : { winnerSide: 2, pts1: POINTS.losePens, pts2: POINTS.winPens };
}

export function isMatchComplete(match) {
  if (match.bye) return true;
  if (match.score1 == null || match.score2 == null) return false;
  // Jogo de ida ou de volta pode terminar empatado: quem decide é o agregado.
  if (match.leg) return true;
  if (match.score1 === match.score2) {
    return match.hasPens && match.pen1 != null && match.pen2 != null && match.pen1 !== match.pen2;
  }
  return true;
}

// ---------- Estatísticas / Classificação ----------
// matches: lista de partidas já jogadas (bye incluído) relevantes para o cálculo.
// byePoints: pontos de ponto-fixo para folga (quando aplicável).
export function computeStandings(playerIds, matches, { byePoints = 0 } = {}) {
  const stats = {};
  for (const id of playerIds) {
    stats[id] = {
      playerId: id,
      points: 0,
      played: 0,
      goalsForNormal: 0,
      goalsAgainstNormal: 0,
      goalsForPens: 0,
      goalsAgainstPens: 0,
      pensPlayed: 0,
      wins: 0,
      byes: 0,
      headToHead: {}, // opponentId -> { pointsFor, pointsAgainst }
    };
  }

  for (const m of matches) {
    if (m.bye) {
      const s = stats[m.byePlayerId];
      if (s) {
        s.byes += 1;
        s.points += m.byePointsOverride != null ? m.byePointsOverride : byePoints;
      }
      continue;
    }
    if (!isMatchComplete(m)) continue;
    const { pts1, pts2 } = matchPoints(m);
    const s1 = stats[m.player1Id];
    const s2 = stats[m.player2Id];
    if (!s1 || !s2) continue;

    s1.played += 1;
    s2.played += 1;
    s1.points += pts1;
    s2.points += pts2;
    s1.goalsForNormal += m.score1;
    s1.goalsAgainstNormal += m.score2;
    s2.goalsForNormal += m.score2;
    s2.goalsAgainstNormal += m.score1;

    if (m.score1 === m.score2 && m.hasPens) {
      s1.pensPlayed += 1;
      s2.pensPlayed += 1;
      s1.goalsForPens += m.pen1;
      s1.goalsAgainstPens += m.pen2;
      s2.goalsForPens += m.pen2;
      s2.goalsAgainstPens += m.pen1;
    }

    if (pts1 > pts2) s1.wins += 1;
    else if (pts2 > pts1) s2.wins += 1;

    if (!s1.headToHead[m.player2Id]) s1.headToHead[m.player2Id] = { pointsFor: 0, pointsAgainst: 0 };
    if (!s2.headToHead[m.player1Id]) s2.headToHead[m.player1Id] = { pointsFor: 0, pointsAgainst: 0 };
    s1.headToHead[m.player2Id].pointsFor += pts1;
    s1.headToHead[m.player2Id].pointsAgainst += pts2;
    s2.headToHead[m.player1Id].pointsFor += pts2;
    s2.headToHead[m.player1Id].pointsAgainst += pts1;
  }

  for (const s of Object.values(stats)) {
    s.gdNormal = s.goalsForNormal - s.goalsAgainstNormal;
    s.gdPens = s.goalsForPens - s.goalsAgainstPens;
  }

  return stats;
}

// Confronto direto entre 3 ou mais empatados. Comparar de dois em dois não
// funciona quando A venceu B, B venceu C e C venceu A: a ordem dependeria do
// acaso. Se todos da faixa se enfrentaram (sempre, no todos contra todos), vale
// a soma de pontos só nos jogos entre eles; quem continuar empatado é comparado
// de novo só entre si. Faixa incompleta segue no critério de dois em dois.
function assignHeadToHeadKeys(list) {
  const groups = new Map();
  for (const s of list) {
    const key = `${s.points}|${s.gdNormal}|${s.goalsForNormal}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const split = (group) => {
    const pts = new Map();
    for (const s of group) {
      const total = group.reduce((sum, o) => sum + (o === s ? 0 : s.headToHead[o.playerId].pointsFor), 0);
      s._h2hKey.push(total);
      if (!pts.has(total)) pts.set(total, []);
      pts.get(total).push(s);
    }
    if (pts.size === 1) return;
    for (const sub of pts.values()) if (sub.length > 1) split(sub);
  };
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    if (!group.every((a) => group.every((b) => a === b || a.headToHead[b.playerId]))) continue;
    for (const s of group) s._h2hKey = [];
    split(group);
  }
}

function compareHeadToHead(a, b) {
  if (a._h2hKey && b._h2hKey) {
    const len = Math.min(a._h2hKey.length, b._h2hKey.length);
    for (let i = 0; i < len; i++) {
      if (a._h2hKey[i] !== b._h2hKey[i]) return b._h2hKey[i] - a._h2hKey[i];
    }
    return 0;
  }
  const h2h = a.headToHead && a.headToHead[b.playerId];
  return h2h ? h2h.pointsAgainst - h2h.pointsFor : 0;
}

// Comparador de desempate, seção 3 das regras (ordem fixa de critérios).
function compareStanding(a, b) {
  if (b.points !== a.points) return b.points - a.points;
  if (b.gdNormal !== a.gdNormal) return b.gdNormal - a.gdNormal;
  if (b.goalsForNormal !== a.goalsForNormal) return b.goalsForNormal - a.goalsForNormal;

  const h2h = compareHeadToHead(a, b);
  if (h2h) return h2h;

  if (b.gdPens !== a.gdPens) return b.gdPens - a.gdPens;
  if (b.goalsForPens !== a.goalsForPens) return b.goalsForPens - a.goalsForPens;

  // último critério: sorteio — decidido de forma estável (mas aleatória) por um "sal"
  // fixo por par, calculado uma vez e cacheado no próprio objeto pelo chamador se quiser
  // reprodutibilidade. Aqui, cai para ordem de id para estabilidade de render.
  return a._tiebreakSalt - b._tiebreakSalt;
}

// Dois jogadores que empataram em TODOS os critérios da regra 5 — a ordem
// entre eles saiu do sorteio (o último critério). Serve pra tela poder avisar
// "esta posição foi decidida por sorteio" em vez de o resultado parecer
// arbitrário e virar reclamação.
export function tiedOnlyByDraw(a, b) {
  if (a.points !== b.points) return false;
  if (a.gdNormal !== b.gdNormal) return false;
  if (a.goalsForNormal !== b.goalsForNormal) return false;
  if (compareHeadToHead(a, b) !== 0) return false;
  if (a.gdPens !== b.gdPens) return false;
  if (a.goalsForPens !== b.goalsForPens) return false;
  return true;
}

// Marca cada faixa de jogadores consecutivos que só o sorteio separou.
// Devolve a mesma lista com drawGroup: null | { id, from, to } — from/to são
// as posições envolvidas, pra tela poder dizer "sorteio decidiu 5º-7º".
export function markDrawGroups(ranked) {
  const out = ranked.map((s) => ({ ...s, drawGroup: null }));
  // Quem entrou pela repescagem teve a posição decidida em campo, não no
  // sorteio — nunca agrupa, mesmo que os números batam com o vizinho.
  const agrupavel = (a, b) => !a.viaRepechage && !b.viaRepechage && tiedOnlyByDraw(a, b);
  let i = 0;
  let groupId = 0;
  while (i < out.length) {
    let j = i;
    while (j + 1 < out.length && agrupavel(out[j], out[j + 1])) j++;
    if (j > i) {
      groupId++;
      const info = { id: groupId, from: out[i].rank, to: out[j].rank };
      for (let k = i; k <= j; k++) out[k].drawGroup = info;
    }
    i = j + 1;
  }
  return out;
}

// Retorna lista ordenada [{ ...stats, rank }] a partir do mapa de stats.
export function rankStandings(statsMap, saltMap = {}) {
  const list = Object.values(statsMap).map((s) => ({
    ...s,
    _tiebreakSalt: saltMap[s.playerId] != null ? saltMap[s.playerId] : Math.random(),
  }));
  assignHeadToHeadKeys(list);
  list.sort(compareStanding);
  return markDrawGroups(list.map((s, i) => ({ ...s, rank: i + 1 })));
}

// ---------- Rodada 1: sorteio aleatório ----------
// playerIds: todos os jogadores ativos.
// Retorna { matches, byePlayerId }
export function generateRound1(playerIds) {
  const shuffled = shuffle(playerIds);
  const matches = [];
  let byePlayerId = null;

  let i = 0;
  if (shuffled.length % 2 === 1) {
    byePlayerId = shuffled[shuffled.length - 1];
    shuffled.pop();
  }
  for (; i < shuffled.length; i += 2) {
    matches.push({ player1Id: shuffled[i], player2Id: shuffled[i + 1] });
  }
  return { matches, byePlayerId };
}

// ---------- Todos contra todos ----------
// Método do círculo: cada rodada tem todo mundo jogando no máximo uma vez, e
// com número ímpar uma pessoa diferente descansa por rodada.
function circleRounds(playerIds) {
  const ids = playerIds.slice();
  if (ids.length % 2 === 1) ids.push(null);
  const n = ids.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = ids[i];
      const b = ids[n - 1 - i];
      if (a != null && b != null) pairs.push({ player1Id: a, player2Id: b });
    }
    rounds.push(pairs);
    ids.splice(1, 0, ids.pop());
  }
  return rounds;
}

function sharesPlayer(m1, m2) {
  if (!m1 || !m2) return false;
  return [m1.player1Id, m1.player2Id].some((id) => id === m2.player1Id || id === m2.player2Id);
}

// Devolve a tabela inteira, na ordem de jogo: [{ player1Id, player2Id, round, turn }].
// Com um console só, quem joga duas seguidas cansa enquanto o outro descansou —
// então sorteia várias tabelas e fica com a que tem menos jogos seguidos da
// mesma pessoa (com 5 jogadores dá pra zerar; com 4 é inevitável).
export function generateRoundRobin(playerIds, turns = 1) {
  const all = [];
  for (let turn = 1; turn <= turns; turn++) {
    let best = null;
    let bestCost = Infinity;
    for (let attempt = 0; attempt < 500 && bestCost > 0; attempt++) {
      let prev = all[all.length - 1];
      let cost = 0;
      const seq = [];
      const rounds = shuffle(circleRounds(shuffle(playerIds)));
      rounds.forEach((pairs, r) => {
        const left = shuffle(pairs);
        while (left.length) {
          const free = left.findIndex((m) => !sharesPlayer(m, prev));
          if (free === -1) cost++;
          prev = left.splice(Math.max(free, 0), 1)[0];
          seq.push({ ...prev, round: (turn - 1) * rounds.length + r + 1, turn });
        }
      });
      if (cost < bestCost) {
        best = seq;
        bestCost = cost;
      }
    }
    all.push(...best);
  }
  return all;
}

// ---------- Rodada 2: pareamento por colocação ----------
// standingsR1: lista ordenada (rankStandings) da R1.
// Regra do ímpar: folga é sempre o último colocado (não sorteio).
export function generateRound2(standingsR1) {
  let ranked = standingsR1.map((s) => s.playerId);
  let byePlayerId = null;

  if (ranked.length % 2 === 1) {
    byePlayerId = ranked[ranked.length - 1];
    ranked = ranked.slice(0, -1);
  }

  const matches = [];
  const n = ranked.length;
  for (let i = 0; i < n / 2; i++) {
    matches.push({ player1Id: ranked[i], player2Id: ranked[n - 1 - i] });
  }
  return { matches, byePlayerId };
}

// ---------- Duelo dos folguistas ----------
// Retorna a partida avulsa, ou null se os dois folguistas forem a mesma pessoa
// (caso raro documentado nas regras — cancelado automaticamente).
export function generateByeDuel(byePlayerR1, byePlayerR2) {
  if (!byePlayerR1 || !byePlayerR2) return null;
  if (byePlayerR1 === byePlayerR2) return null;
  return { player1Id: byePlayerR1, player2Id: byePlayerR2 };
}

// ---------- Corte para o mata-mata ----------
export function applyCutoff(rankedStandings, cutoffSize) {
  return rankedStandings.slice(0, cutoffSize).map((s) => s.playerId);
}

// ---------- Chaveamento cruzado (seed-protected bracket) ----------
// Ordens de seed clássicas para proteger cabeças de chave até a final.
const BRACKET_SEED_ORDER = {
  4: [1, 4, 2, 3],
  8: [1, 8, 4, 5, 2, 7, 3, 6],
  16: [1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11],
};

// topPlayerIds: array já ordenado por classificação (index 0 = 1º colocado).
// Retorna a lista de jogos da primeira fase do mata-mata, na ordem do chaveamento.
export function generateBracketFirstRound(topPlayerIds) {
  const size = topPlayerIds.length;
  const order = BRACKET_SEED_ORDER[size];
  if (!order) throw new Error(`Tamanho de chaveamento não suportado: ${size}`);

  const bySeed = (seed) => topPlayerIds[seed - 1];
  const matches = [];
  for (let i = 0; i < order.length; i += 2) {
    matches.push({ player1Id: bySeed(order[i]), player2Id: bySeed(order[i + 1]) });
  }
  return matches;
}

// Dado os vencedores da fase anterior do mata-mata (na ordem dos jogos), monta a
// próxima fase (semis a partir de quartas, final a partir de semis).
export function generateNextBracketRound(previousWinnersInOrder) {
  const matches = [];
  for (let i = 0; i < previousWinnersInOrder.length; i += 2) {
    matches.push({
      player1Id: previousWinnersInOrder[i],
      player2Id: previousWinnersInOrder[i + 1],
    });
  }
  return matches;
}

// Disputa de 3º lugar: os dois perdedores da semifinal.
export function generateThirdPlaceMatch(semiLosersInOrder) {
  if (semiLosersInOrder.length !== 2) return null;
  return { player1Id: semiLosersInOrder[0], player2Id: semiLosersInOrder[1] };
}

export function bracketStageName(size) {
  if (size === 16) return 'Oitavas de final';
  if (size === 8) return 'Quartas de final';
  if (size === 4) return 'Semifinal';
  if (size === 2) return 'Final';
  return `Fase (${size})`;
}
