// Does an automatic transcript read like one real language?
// The speech service never says "I don't know this language": given one it doesn't support, it writes confident
// nonsense, often switching language and alphabet from phrase to phrase. These checks notice that, so the user can
// be asked for the language before the rest of the clip (or an edit) is paid for.
const SCRIPTS = [
  ['cjk', /[\u3040-\u30ff\u3400-\u9fff]/g], ['hangul', /[\uac00-\ud7af\u1100-\u11ff]/g], ['cyrillic', /[\u0400-\u04ff]/g],
  ['greek', /[\u0370-\u03ff]/g], ['arabic', /[\u0600-\u06ff]/g], ['hebrew', /[\u0590-\u05ff]/g], ['devanagari', /[\u0900-\u097f]/g],
  ['thai', /[\u0e00-\u0e7f]/g], ['latin', /[a-z\u00c0-\u024f\u1e00-\u1eff]/gi],
];
const w = s => new Set(s.split(' '));
// the commonest small words of each language; real speech is full of them, nonsense isn't
const SUPPORTED = {
  en: w("the a an and to of in is it that you i we he she they this for on with are was be have has do not but so what your my just can if at or as all from there it's don't i'm that's you're like know"),
  de: w('der die das und ist nicht ich du wir sie es ein eine einen zu in den dem mit auf für von im auch so aber wenn wie was man hat haben sind war dass oder noch nur mir mich dann schon ja'),
  fr: w("le la les de des du un une et est que qui je tu il elle on nous vous ils ne pas pour dans en ce ça sur avec plus mais ou au aux se c'est j'ai sont a été comme tout si y"),
  es: w('el la los las de del que y a en un una es no se lo por con para su al como más pero le me mi tu yo si ya o este esta esto muy todo cuando hay son está eso porque'),
  pt: w('o a os as de do da dos das que e é em um uma não se por com para no na mais mas eu você ele ela isso esse essa muito como quando já tem são foi meu sua então ao'),
  it: w('il lo la i gli le di del della che e è a in un una non si per con da mi ti ci come più ma anche se sono ho hai ha questo questa quello perché al nel poi io tu'),
  pl: w('i w na z do że się nie to jest jak ale o co tak za od po dla czy ja ty my on ona są był tym tego ten ta już tylko bardzo mnie mam jeszcze jego przez a może'),
  tr: w('bir ve bu da de için çok ne o ben sen biz var yok mı mi ama gibi daha kadar ile olarak şey en her sonra şimdi değil ki ya olan bunu nasıl benim zaman diye hiç böyle'),
  hu: w('a az és hogy nem is egy ez de meg van ha csak már még mert vagy volt mi én te ő azt ezt nagyon el ki be fel lehet kell most itt ami aki minden úgy így'),
  id: w('yang dan di ini itu dengan untuk tidak dari dalam akan pada juga ke karena ada saya kita kamu anda aku mereka bisa sudah lebih kalau atau apa jadi oleh adalah seperti tak nak dia kami lagi boleh'),
  vi: w('là và của có không một những các được cho trong với này người đã tôi bạn anh em chúng ta thì mà để khi như rất cũng nhưng nó đó ở ra làm gì sẽ nhiều rồi'),
  fil: w('ang ng sa na at ay mga ako ka ko mo ito yung hindi siya para po kung may lang naman ba niya tayo kami kayo din rin pa si nga kasi pero wala dito'),
};
const UNSUPPORTED = {
  et: w('ja on ei et see ma sa ta me te nad mina sina oma kui siis aga ka või mis kes nii olen oled oli kõik väga seda selle nüüd ning kuidas mida seoses läbi raha'),
  fi: w('ja on ei että se minä sinä hän me te ne oma kun niin mutta myös tai mikä joka olen olet oli kaikki tämä sen nyt sitten kuin ovat mitä jos vain mä sä'),
  lv: w('un ir ka es tu viņš mēs jūs bet ar uz no par kas tas tā šis kā vai ja lai jau tikai ļoti man ne nav bija'),
  lt: w('ir yra kad aš tu jis mes jūs bet su į iš tai kaip ar jau tik labai man ne nėra buvo kas šis apie'),
  nl: w('de het een en van is ik je dat niet in we ze op te zijn met voor maar die er wat ook als naar om dan aan heb nog wel'),
  sv: w('och det att i en jag är som på du inte för med har den vi av ett så men om man till kan nu var de här'),
  no: w('og det at i en jeg er som på du ikke for med har den vi av et så men om man til kan nå var de her'),
};
const NAMES = { et: 'Estonian or Finnish', fi: 'Estonian or Finnish', lv: 'Latvian', lt: 'Lithuanian', nl: 'Dutch', sv: 'Swedish', no: 'Norwegian' };

const share = (texts, set) => { const x = texts.join(' ').toLowerCase().match(/[\p{L}']+/gu) || []; return { words: x.length, part: x.filter(y => set.has(y)).length / (x.length || 1) }; };
// Is it worth letting the Estonian model listen? check: what checkSpeech said about the automatic text. The service's
// nonsense for Estonian and for Finnish looks the same, so the browser's languages break the tie.
export function maybeEstonian(check, langs = globalThis.navigator?.languages || []) {
  const mine = langs.map(l => l.slice(0, 2)).find(l => l === 'et' || l === 'fi');
  return !check.ok && mine !== 'fi' && (check.guess === NAMES.et || (!check.guess && mine === 'et'));
}
// Does what the Estonian model wrote read as Estonian? Over half-minute pieces of real speech: 22 to 45% of the words
// are in the list, and at least 1.5 times as many as in the Finnish one.
export function readsEstonian(texts) {
  const et = share(texts, UNSUPPORTED.et), fi = share(texts, UNSUPPORTED.fi);
  return et.words >= 8 && et.part >= 0.15 && et.part > fi.part * 1.25;
}

// texts: one string per phrase → { ok, why: 'mixed' | 'unknown' | 'unsupported', guess }
export function checkSpeech(texts) {
  const seen = {}; let n = 0;
  for (const t of texts) {
    const c = SCRIPTS.map(([k, re]) => [k, (t.match(re) || []).length]).sort((a, b) => b[1] - a[1])[0];
    if (c[1] < 3) continue; // "嗯", "ok": noises get written in any language
    seen[c[0]] = (seen[c[0]] || 0) + 1; n++;
  }
  if (n < 5) return { ok: true }; // too little to judge
  const [top, most] = Object.entries(seen).sort((a, b) => b[1] - a[1])[0];
  if (most / n < 0.85) return { ok: false, why: 'mixed' };
  if (top !== 'latin') return { ok: true };
  const words = texts.join(' ').toLowerCase().replace(/’/g, "'").match(/[\p{L}']+/gu) || [];
  if (words.length < 25) return { ok: true };
  const best = set => Object.entries(set).map(([k, s]) => [k, words.filter(x => s.has(x)).length / words.length]).sort((a, b) => b[1] - a[1])[0];
  const yes = best(SUPPORTED), no = best(UNSUPPORTED);
  if (no[1] >= 0.1 && no[1] > yes[1] * 1.25) return { ok: false, why: 'unsupported', guess: NAMES[no[0]] };
  return yes[1] >= 0.08 ? { ok: true } : { ok: false, why: 'unknown' };
}
