// All champions, rivals and monsters are plain data. The same skill records drive the player, allies and enemies.

export type CC = 'air' | 'stun' | 'slow' | 'root' | 'silence' | 'charm';
export type StatusType = CC | 'blind' | 'haste' | 'armor' | 'invis' | 'poison' | 'brace' | 'spin' | 'atkUp' | 'mark' | 'overheat' | 'reveal' | 'regen';
export interface StatusSpec { t: StatusType; d: number; v?: number }

/** What a skill does, step by step. Damage = (base + perRank*(rank-1)) + ratio*attack. */
export type Fx =
  | { k: 'melee'; range: number; arc: number; dmg: number; up?: number; ratio: number; st?: StatusSpec[]; kb?: number; lift?: number; heavy?: boolean; vis?: string; delay?: number }
  | { k: 'line'; range: number; w: number; dmg: number; up?: number; ratio: number; st?: StatusSpec[]; lift?: number; heavy?: boolean; vis?: string; stack?: string }
  | { k: 'proj'; vis: string; speed: number; range: number; r: number; dmg: number; up?: number; ratio: number; st?: StatusSpec[]; lift?: number; pierce?: boolean; back?: boolean; n?: number; spread?: number; home?: number; boom?: number; heavy?: boolean; stopChamp?: boolean; global?: boolean; missing?: number; pull?: number; chain?: boolean; kb?: number; wallStop?: boolean; hgt?: number }
  | { k: 'area'; at: 'self' | 'aim'; r: number; dmg: number; up?: number; ratio: number; delay?: number; st?: StatusSpec[]; lift?: number; heavy?: boolean; vis: string; ticks?: number; every?: number; follow?: boolean; missing?: number; kb?: number }
  | { k: 'dash'; dist: number; speed: number; dmg?: number; up?: number; ratio?: number; r?: number; st?: StatusSpec[]; lift?: number; stop?: boolean; vis?: string; heavy?: boolean }
  | { k: 'buff'; st: StatusSpec[]; vis?: string }
  | { k: 'fn'; f: string; [x: string]: unknown };

export interface AiHint { use: 'poke' | 'engage' | 'burst' | 'buff' | 'guard' | 'escape' | 'finish' | 'trap'; min?: number; max: number; hp?: number }
export interface SkillDef {
  id: string; name: string; desc: string; cd: number; mana: number; cast: number; rec: number; clip: string; move: number; // move: speed factor while casting
  shape: 'line' | 'circle' | 'cone' | 'self' | 'dash' | 'global' | 'target'; range: number; w?: number; fx: Fx[]; ai: AiHint; warn?: boolean; snd: string; ex?: Record<string, number>;
}
export interface ChampDef {
  id: string; name: string; title: string; role: string; blurb: string; passive: { id: string; name: string; desc: string }; bars: [number, number, number, number]; // health, damage, speed, difficulty 0..1
  hp: number; mana: number; atk: number; armor: number; ms: number; as: number; range: number; ranged: boolean; radius: number; atkFx: Fx[]; atkCast: number; atkClips: string[]; atkSnd: string; skills: [SkillDef, SkillDef, SkillDef, SkillDef]; playable: boolean; color: string;
}
const sk = (d: Omit<SkillDef, 'rec' | 'move'> & Partial<SkillDef>): SkillDef => ({ rec: 0.12, move: 0.25, ...d });

export const CHAMPS: Record<string, ChampDef> = {
  kaze: {
    id: 'kaze', name: 'KAZE', title: 'Kiếm khách lang thang', role: 'Đấu sĩ', color: '#2f74c8', playable: true, bars: [0.55, 0.8, 0.98, 0.7],
    blurb: 'Chàng kiếm sĩ cưỡi gió, lao xuyên đội hình và chém kẻ địch khi chúng còn lơ lửng trên không.', passive: { id: 'wind', name: 'Khiên Gió', desc: 'Di chuyển sẽ tích gió. Khi đầy, một lớp khiên gió chặn trọn một đòn đánh.' },
    hp: 960, mana: 300, atk: 66, armor: 28, ms: 8.9, as: 1.75, range: 3.0, ranged: false, radius: 0.42, atkCast: 0.13, atkClips: ['a1', 'a2', 'a3'], atkSnd: 'slash', atkFx: [{ k: 'melee', range: 3.1, arc: 1.15, dmg: 0, ratio: 1, vis: 'slash' }],
    skills: [
      sk({ id: 'thrust', name: 'Đâm Gió', desc: 'Đâm thẳng cực nhanh. Cú đâm thứ ba phóng ra một cơn lốc hất tung mọi kẻ địch.', cd: 5, mana: 0, cast: 0.14, clip: 's1', shape: 'line', range: 5.6, w: 1.5, fx: [{ k: 'fn', f: 'thrust' }], ai: { use: 'poke', max: 6 }, snd: 'slash', ex: { cdHit: 1.6 }, move: 0.5 }),
      sk({ id: 'windwall', name: 'Tường Gió', desc: 'Dựng bức tường gió chặn mọi vật thể bay của kẻ địch trong 4 giây.', cd: 14, mana: 40, cast: 0.18, clip: 's2', shape: 'line', range: 4, w: 9, fx: [{ k: 'fn', f: 'windwall', d: 4 }], ai: { use: 'guard', max: 18 }, snd: 'wind' }),
      sk({ id: 'windstep', name: 'Lướt Xuyên', desc: 'Lướt xuyên qua kẻ địch, gây sát thương dọc đường đi.', cd: 5, mana: 15, cast: 0.03, clip: 's3', shape: 'dash', range: 8, w: 1.6, fx: [{ k: 'dash', dist: 8, speed: 36, dmg: 55, up: 18, ratio: 0.35, r: 1.35, vis: 'wind' }], ai: { use: 'engage', min: 3, max: 10 }, snd: 'dash', rec: 0.02 }),
      sk({ id: 'skyslash', name: 'Trảm Phong Thiên', desc: 'Dịch chuyển tới những kẻ đang bị hất tung và chém liên hoàn giữa không trung. Nếu chưa có ai bay, một luồng gió sẽ hất tung kẻ địch phía trước.', cd: 55, mana: 80, cast: 0.05, clip: 'r', shape: 'circle', range: 18, fx: [{ k: 'fn', f: 'skyslash', dmg: 200, up: 110, ratio: 1.5 }], ai: { use: 'burst', max: 16 }, snd: 'ultKaze' }),
    ],
  },
  kitsu: {
    id: 'kitsu', name: 'KITSU', title: 'Hồ ly mê hoặc', role: 'Pháp sư', color: '#e86aa0', playable: true, bars: [0.35, 0.85, 0.8, 0.6],
    blurb: 'Cô cáo chín đuôi màu hồng với quả cầu sáng, rải lửa hồ ly và khiến kẻ địch say đắm bước theo.', passive: { id: 'essence', name: 'Hút Tinh Hoa', desc: 'Một kỹ năng trúng từ hai kẻ địch trở lên sẽ hồi máu cho Kitsu.' },
    hp: 880, mana: 480, atk: 60, armor: 22, ms: 8.5, as: 1.45, range: 12.5, ranged: true, radius: 0.4, atkCast: 0.13, atkClips: ['a1', 'a2', 'a3'], atkSnd: 'magicShot', atkFx: [{ k: 'proj', vis: 'spark', speed: 32, range: 13.5, r: 0.4, dmg: 0, ratio: 1, home: 3 }],
    skills: [
      sk({ id: 'orb', name: 'Cầu Linh Hồn', desc: 'Ném quả cầu xuyên qua kẻ địch, gây sát thương cả lượt đi lẫn lượt về.', cd: 6, mana: 55, cast: 0.2, clip: 's1', shape: 'line', range: 15, w: 1.8, fx: [{ k: 'proj', vis: 'orb', speed: 24, range: 15, r: 0.9, dmg: 62, up: 30, ratio: 0.55, pierce: true, back: true }], ai: { use: 'poke', max: 14.5 }, snd: 'orb', warn: true }),
      sk({ id: 'foxfire', name: 'Lửa Hồ Ly', desc: 'Gọi ba ngọn lửa tự tìm đến kẻ địch gần nhất.', cd: 8, mana: 40, cast: 0.14, clip: 's2', shape: 'circle', range: 11, fx: [{ k: 'fn', f: 'foxfire', n: 3, dmg: 55, up: 24, ratio: 0.4 }], ai: { use: 'burst', max: 10 }, snd: 'fire', move: 0.8 }),
      sk({ id: 'charm', name: 'Trái Tim Mê Hoặc', desc: 'Gửi một trái tim. Kẻ đầu tiên trúng phải sẽ ngẩn ngơ bước về phía Kitsu.', cd: 11, mana: 65, cast: 0.24, clip: 's3', shape: 'line', range: 15, w: 1.5, fx: [{ k: 'proj', vis: 'heart', speed: 21, range: 15, r: 0.75, dmg: 60, up: 32, ratio: 0.4, st: [{ t: 'charm', d: 1.6 }] }], ai: { use: 'engage', max: 13.5 }, snd: 'charm', warn: true }),
      sk({ id: 'foxdash', name: 'Vũ Điệu Linh Hồ', desc: 'Lướt tối đa ba lần liên tiếp, mỗi lần bắn đạn phép vào các kẻ địch gần đó.', cd: 58, mana: 90, cast: 0.03, clip: 'r', shape: 'dash', range: 8, w: 1.2, fx: [{ k: 'fn', f: 'foxdash', dist: 8, n: 3, dmg: 80, up: 40, ratio: 0.45 }], ai: { use: 'burst', max: 13 }, snd: 'dash', ex: { charges: 3, window: 10 }, rec: 0.02 }),
    ],
  },
  dyna: {
    id: 'dyna', name: 'DYNA', title: 'Xạ thủ điên cuồng', role: 'Xạ thủ', color: '#f08a24', playable: true, bars: [0.32, 0.98, 0.62, 0.65],
    blurb: 'Hai bím tóc cam dài ngoằng, một khẩu súng sáu nòng và một ống phóng tên lửa to hơn cả người.', passive: { id: 'rush', name: 'Phấn Khích', desc: 'Hạ gục tướng hoặc phá trụ sẽ được chạy cực nhanh trong 5 giây.' },
    hp: 830, mana: 340, atk: 60, armor: 20, ms: 8.1, as: 2.2, range: 15, ranged: true, radius: 0.4, atkCast: 0.03, atkClips: ['a1'], atkSnd: 'gatling', atkFx: [{ k: 'proj', vis: 'bullet', speed: 62, range: 16, r: 0.32, dmg: 0, ratio: 0.72 }],
    skills: [
      sk({ id: 'switch', name: 'Tráo Đồ Chơi', desc: 'Đổi giữa súng sáu nòng (bắn càng lâu càng nhanh) và ống phóng tên lửa (tầm xa hơn, nổ diện rộng).', cd: 1, mana: 0, cast: 0.12, clip: 's1', shape: 'self', range: 0, fx: [{ k: 'fn', f: 'switch' }], ai: { use: 'buff', max: 22 }, snd: 'switch', move: 0.9 }),
      sk({ id: 'zap', name: 'Tia Sét Rít', desc: 'Bắn tia điện tầm cực xa, làm chậm kẻ đầu tiên trúng phải.', cd: 8, mana: 50, cast: 0.45, clip: 's2', shape: 'line', range: 40, w: 1.2, fx: [{ k: 'proj', vis: 'zap', speed: 66, range: 40, r: 0.6, dmg: 70, up: 45, ratio: 0.9, st: [{ t: 'slow', d: 2, v: 0.45 }] }], ai: { use: 'poke', max: 34 }, snd: 'zap', warn: true, move: 0 }),
      sk({ id: 'chomp', name: 'Răng Giả Dây Cót', desc: 'Ném ba chiếc bẫy răng đồ chơi. Kẻ dẫm phải bị cắn chặt tại chỗ.', cd: 13, mana: 60, cast: 0.2, clip: 's3', shape: 'circle', range: 13, w: 3, fx: [{ k: 'fn', f: 'chomp', dmg: 80, up: 40, ratio: 0.4, d: 1.6 }], ai: { use: 'trap', max: 11 }, snd: 'throw' }),
      sk({ id: 'megarocket', name: 'Tên Lửa Siêu To', desc: 'Phóng quả tên lửa khổng lồ bay xuyên bản đồ. Mục tiêu càng ít máu càng đau.', cd: 62, mana: 100, cast: 0.55, clip: 'r', shape: 'global', range: 300, w: 3, fx: [{ k: 'proj', vis: 'mega', speed: 46, range: 320, r: 1.5, dmg: 220, up: 120, ratio: 1.1, boom: 7, heavy: true, global: true, stopChamp: true, missing: 0.28 }], ai: { use: 'finish', max: 90, hp: 0.4 }, snd: 'mega', warn: true, move: 0 }),
    ],
  },
  piston: {
    id: 'piston', name: 'PISTON', title: 'Người máy hơi nước', role: 'Đỡ đòn / Hỗ trợ', color: '#f2c22e', playable: true, bars: [0.88, 0.5, 0.4, 0.55],
    blurb: 'Nồi hơi biết đi với bàn tay sắt vàng khổng lồ gắn lò xo. Tóm được ai là kéo người đó về.', passive: { id: 'boiler', name: 'Van An Toàn', desc: 'Khi máu xuống thấp, nồi hơi phun ra một lớp khiên lớn.' },
    hp: 1320, mana: 380, atk: 64, armor: 42, ms: 7.4, as: 1.15, range: 3.6, ranged: false, radius: 0.62, atkCast: 0.22, atkClips: ['a1', 'a2', 'a3'], atkSnd: 'punch', atkFx: [{ k: 'melee', range: 3.8, arc: 0.95, dmg: 0, ratio: 1, vis: 'punch', kb: 1.5 }],
    skills: [
      sk({ id: 'grab', name: 'Bàn Tay Lò Xo', desc: 'Phóng bàn tay sắt, tóm kẻ địch đầu tiên và kéo về phía mình.', cd: 11, mana: 60, cast: 0.34, clip: 's1', shape: 'line', range: 18, w: 1.5, fx: [{ k: 'proj', vis: 'hand', speed: 34, range: 18, r: 0.8, dmg: 80, up: 45, ratio: 0.5, st: [{ t: 'stun', d: 0.75 }], pull: 1, chain: true }], ai: { use: 'engage', min: 4, max: 16.5 }, snd: 'spring', warn: true, rec: 0.4, move: 0 }),
      sk({ id: 'overdrive', name: 'Tăng Áp', desc: 'Chạy và đánh nhanh trong 3,5 giây, sau đó máy nóng nên chậm lại một chút.', cd: 13, mana: 40, cast: 0.1, clip: 's2', shape: 'self', range: 0, fx: [{ k: 'buff', st: [{ t: 'haste', d: 3.5, v: 0.6 }, { t: 'atkUp', d: 3.5, v: 0.5 }, { t: 'overheat', d: 3.5 }], vis: 'steam' }], ai: { use: 'engage', min: 6, max: 24 }, snd: 'steam', move: 1, rec: 0 }),
      sk({ id: 'uppercut', name: 'Móc Ngược', desc: 'Cú móc cực mạnh hất mục tiêu bay lên không.', cd: 7, mana: 35, cast: 0.24, clip: 's3', shape: 'cone', range: 4.4, w: 1.9, fx: [{ k: 'melee', range: 4.4, arc: 0.95, dmg: 70, up: 35, ratio: 0.9, lift: 1.05, heavy: true, vis: 'upper' }], ai: { use: 'burst', max: 4 }, snd: 'upper', move: 0.6 }),
      sk({ id: 'storm', name: 'Trường Điện', desc: 'Xả điện quanh mình, gây sát thương và khiến mọi kẻ địch gần đó câm lặng.', cd: 52, mana: 90, cast: 0.36, clip: 'r', shape: 'self', range: 9.5, fx: [{ k: 'area', at: 'self', r: 9.5, dmg: 210, up: 110, ratio: 0.8, st: [{ t: 'silence', d: 1.8 }], vis: 'storm', heavy: true }], ai: { use: 'burst', max: 8 }, snd: 'storm' }),
    ],
  },
  valor: {
    id: 'valor', name: 'VALOR', title: 'Hiệp sĩ xoay vòng', role: 'Dũng sĩ', color: '#c83232', playable: true, bars: [0.98, 0.68, 0.6, 0.25],
    blurb: 'Mũ sắt vuông, áo choàng đỏ và thanh kiếm cao bằng chính mình. Cứ xoay là thắng.', passive: { id: 'regen', name: 'Kiên Trì', desc: 'Không nhận sát thương trong 6 giây thì tự hồi máu liên tục.' },
    hp: 1440, mana: 0, atk: 68, armor: 40, ms: 8.0, as: 1.2, range: 3.8, ranged: false, radius: 0.52, atkCast: 0.22, atkClips: ['a1', 'a2', 'a3'], atkSnd: 'heavySlash', atkFx: [{ k: 'melee', range: 4.0, arc: 1.25, dmg: 0, ratio: 1, vis: 'bigslash' }],
    skills: [
      sk({ id: 'charge', name: 'Bổ Kiếm Câm Lặng', desc: 'Lao tới bổ kiếm, khiến kẻ trúng đòn không dùng được kỹ năng.', cd: 7, mana: 0, cast: 0.03, clip: 's1', shape: 'dash', range: 9, w: 2, fx: [{ k: 'dash', dist: 9, speed: 24, dmg: 75, up: 35, ratio: 0.8, r: 1.9, st: [{ t: 'silence', d: 1.6 }], stop: true, vis: 'charge', heavy: true }], ai: { use: 'engage', max: 9 }, snd: 'dash' }),
      sk({ id: 'brace', name: 'Vào Thế', desc: 'Dựng kiếm thủ thế, giảm mạnh sát thương nhận vào trong 3 giây.', cd: 14, mana: 0, cast: 0.05, clip: 's2', shape: 'self', range: 0, fx: [{ k: 'buff', st: [{ t: 'brace', d: 3, v: 0.6 }], vis: 'brace' }], ai: { use: 'guard', max: 9, hp: 0.6 }, snd: 'brace', move: 1, rec: 0 }),
      sk({ id: 'spin', name: 'Lốc Xoáy Thép', desc: 'Xoay tròn cùng thanh kiếm, chém mọi thứ xung quanh trong 3 giây.', cd: 9, mana: 0, cast: 0.05, clip: 's3', shape: 'self', range: 4.6, fx: [{ k: 'fn', f: 'spin', d: 3, r: 4.6, dmg: 24, up: 9, ratio: 0.36, every: 0.34 }], ai: { use: 'burst', max: 4.5 }, snd: 'spin', move: 1, rec: 0 }),
      sk({ id: 'skysword', name: 'Thiên Kiếm Phán Quyết', desc: 'Một thanh kiếm bút chì khổng lồ rơi từ trời xuống một kẻ địch. Máu càng thấp càng đau.', cd: 56, mana: 0, cast: 0.4, clip: 'r', shape: 'target', range: 16, w: 3.2, fx: [{ k: 'fn', f: 'skysword', r: 3.2, dmg: 230, up: 120, ratio: 0.8, missing: 0.34, delay: 0.55 }], ai: { use: 'finish', max: 15, hp: 0.5 }, snd: 'ultValor', warn: true, move: 0 }),
    ],
  },
  // ------------------------------------------------------------ enemy-only champions
  spore: {
    id: 'spore', name: 'SPORE', title: 'Trinh sát mũ nấm', role: 'Trinh sát', color: '#5aa83c', playable: false, bars: [0.3, 0.6, 0.8, 0.5], blurb: 'Bé tí, đội mũ nấm, thích chơi trò trốn tìm.', passive: { id: 'none', name: '', desc: '' },
    hp: 820, mana: 400, atk: 46, armor: 16, ms: 8.4, as: 1.3, range: 12, ranged: true, radius: 0.35, atkCast: 0.13, atkClips: ['a1'], atkSnd: 'dart', atkFx: [{ k: 'proj', vis: 'dart', speed: 34, range: 13, r: 0.3, dmg: 0, ratio: 0.8, st: [{ t: 'poison', d: 2.5, v: 9 }] }],
    skills: [
      sk({ id: 'blind', name: 'Phi Tiêu Mù Mắt', desc: '', cd: 9, mana: 40, cast: 0.24, clip: 's1', shape: 'line', range: 14, w: 1.2, fx: [{ k: 'proj', vis: 'blind', speed: 25, range: 14, r: 0.6, dmg: 55, up: 25, ratio: 0.4, st: [{ t: 'blind', d: 2.2 }] }], ai: { use: 'poke', max: 12.5 }, snd: 'dart', warn: true }),
      sk({ id: 'vanish', name: 'Biến Mất', desc: '', cd: 13, mana: 30, cast: 0.05, clip: 'cast', shape: 'self', range: 0, fx: [{ k: 'buff', st: [{ t: 'invis', d: 3.6 }, { t: 'haste', d: 3.6, v: 0.35 }], vis: 'poof' }], ai: { use: 'escape', max: 16, hp: 0.55 }, snd: 'poof', move: 1, rec: 0 }),
      sk({ id: 'shroom', name: 'Nấm Nổ', desc: '', cd: 7, mana: 40, cast: 0.2, clip: 's3', shape: 'circle', range: 9, w: 3, fx: [{ k: 'fn', f: 'shroom', dmg: 80, up: 35, ratio: 0.4 }], ai: { use: 'trap', max: 10 }, snd: 'throw' }),
      sk({ id: 'megashroom', name: 'Mưa Nấm', desc: '', cd: 40, mana: 80, cast: 0.3, clip: 's1', shape: 'circle', range: 13, w: 5, fx: [{ k: 'area', at: 'aim', r: 5, dmg: 130, up: 60, ratio: 0.6, delay: 0.9, st: [{ t: 'slow', d: 2, v: 0.4 }], vis: 'shroomrain' }], ai: { use: 'burst', max: 12 }, snd: 'throw', warn: true }),
    ],
  },
  umbra: {
    id: 'umbra', name: 'UMBRA', title: 'Sát thủ mặt nạ bóng', role: 'Sát thủ', color: '#7a4fc0', playable: false, bars: [0.5, 0.95, 0.95, 0.9], blurb: 'Để lại bóng rồi hoán đổi vị trí với chính cái bóng ấy.', passive: { id: 'none', name: '', desc: '' },
    hp: 1020, mana: 300, atk: 68, armor: 26, ms: 9.0, as: 1.6, range: 3.0, ranged: false, radius: 0.42, atkCast: 0.13, atkClips: ['a1', 'a2'], atkSnd: 'slash', atkFx: [{ k: 'melee', range: 3.1, arc: 1.1, dmg: 0, ratio: 0.9, vis: 'slash' }],
    skills: [
      sk({ id: 'shuriken', name: 'Phi Đao Xoay', desc: '', cd: 6, mana: 30, cast: 0.3, clip: 's1', shape: 'line', range: 17, w: 1.4, fx: [{ k: 'fn', f: 'shuriken', dmg: 75, up: 35, ratio: 0.8 }], ai: { use: 'poke', max: 15 }, snd: 'blade', warn: true, move: 0.3 }),
      sk({ id: 'shadow', name: 'Phân Bóng', desc: '', cd: 12, mana: 25, cast: 0.1, clip: 's2', shape: 'line', range: 9, w: 1, fx: [{ k: 'fn', f: 'shadow', dist: 9 }], ai: { use: 'engage', min: 3, max: 15 }, snd: 'shadow', move: 1, rec: 0 }),
      sk({ id: 'shadowspin', name: 'Vũ Điệu Bóng', desc: '', cd: 5, mana: 25, cast: 0.12, clip: 's3', shape: 'self', range: 3.8, fx: [{ k: 'fn', f: 'shadowspin', r: 3.8, dmg: 55, up: 28, ratio: 0.5 }], ai: { use: 'burst', max: 3.6 }, snd: 'spin', move: 1 }),
      sk({ id: 'deathmark', name: 'Ấn Tử', desc: '', cd: 45, mana: 60, cast: 0.16, clip: 'r', shape: 'target', range: 12, fx: [{ k: 'fn', f: 'deathmark', dmg: 120, up: 80, ratio: 0.9 }], ai: { use: 'burst', max: 10, hp: 0.75 }, snd: 'shadow' }),
    ],
  },
  warden: {
    id: 'warden', name: 'WARDEN', title: 'Cai ngục đèn xanh', role: 'Kiểm soát', color: '#4fc878', playable: false, bars: [0.85, 0.5, 0.45, 0.8], blurb: 'Bóng ma lưng gù, đèn lồng xanh và lưỡi móc xích dài.', passive: { id: 'none', name: '', desc: '' },
    hp: 1450, mana: 400, atk: 56, armor: 40, ms: 7.4, as: 0.95, range: 5.5, ranged: false, radius: 0.55, atkCast: 0.26, atkClips: ['a1'], atkSnd: 'chain', atkFx: [{ k: 'melee', range: 5.8, arc: 0.7, dmg: 0, ratio: 1, vis: 'chain' }],
    skills: [
      sk({ id: 'hook', name: 'Móc Xích', desc: '', cd: 10, mana: 50, cast: 0.62, clip: 's1', shape: 'line', range: 20, w: 1.5, fx: [{ k: 'proj', vis: 'hook', speed: 30, range: 20, r: 0.8, dmg: 90, up: 40, ratio: 0.4, st: [{ t: 'stun', d: 1.0 }], pull: 0.7, chain: true }], ai: { use: 'engage', min: 4, max: 18 }, snd: 'chain', warn: true, rec: 0.45, move: 0 }),
      sk({ id: 'lanternShield', name: 'Đèn Che Chở', desc: '', cd: 13, mana: 40, cast: 0.2, clip: 'cast', shape: 'self', range: 9, fx: [{ k: 'fn', f: 'lanternShield', v: 130, up: 50, r: 10 }], ai: { use: 'guard', max: 14, hp: 0.8 }, snd: 'magic', move: 1 }),
      sk({ id: 'flay', name: 'Quật Xích', desc: '', cd: 8, mana: 40, cast: 0.24, clip: 's3', shape: 'cone', range: 7, w: 2, fx: [{ k: 'melee', range: 7, arc: 1.0, dmg: 70, up: 30, ratio: 0.4, st: [{ t: 'slow', d: 1.4, v: 0.45 }], kb: -7, vis: 'chain', heavy: true }], ai: { use: 'burst', max: 6.5 }, snd: 'chain', warn: true, move: 0.2 }),
      sk({ id: 'boxring', name: 'Vòng Giam', desc: '', cd: 40, mana: 80, cast: 0.4, clip: 'r', shape: 'self', range: 7.5, fx: [{ k: 'fn', f: 'boxring', r: 7.5, d: 4.5, dmg: 110, up: 50, ratio: 0.4 }], ai: { use: 'burst', max: 5.5 }, snd: 'ice', warn: true }),
    ],
  },
  boulder: {
    id: 'boulder', name: 'BOULDER', title: 'Khổng lồ đá', role: 'Đỡ đòn', color: '#d87a3a', playable: false, bars: [1, 0.6, 0.3, 0.4], blurb: 'Bốn mét đá tảng trên hai cái chân que.', passive: { id: 'none', name: '', desc: '' },
    hp: 2300, mana: 400, atk: 82, armor: 65, ms: 6.0, as: 0.7, range: 4.6, ranged: false, radius: 1.25, atkCast: 0.32, atkClips: ['a1', 'a2'], atkSnd: 'smash', atkFx: [{ k: 'melee', range: 5.0, arc: 1.1, dmg: 0, ratio: 1, vis: 'smash', kb: 2 }],
    skills: [
      sk({ id: 'shard', name: 'Ném Đá', desc: '', cd: 8, mana: 40, cast: 0.3, clip: 's1', shape: 'line', range: 18, w: 1.8, fx: [{ k: 'proj', vis: 'rock', speed: 19, range: 18, r: 0.95, dmg: 80, up: 35, ratio: 0.4, st: [{ t: 'slow', d: 2, v: 0.4 }], heavy: true }], ai: { use: 'poke', max: 16 }, snd: 'throw', warn: true, move: 0 }),
      sk({ id: 'stoneskin', name: 'Da Đá', desc: '', cd: 14, mana: 30, cast: 0.1, clip: 'cast', shape: 'self', range: 0, fx: [{ k: 'buff', st: [{ t: 'armor', d: 5, v: 60 }], vis: 'brace' }], ai: { use: 'guard', max: 10, hp: 0.8 }, snd: 'brace', move: 1, rec: 0 }),
      sk({ id: 'slam', name: 'Dập Đất', desc: '', cd: 8, mana: 40, cast: 0.55, clip: 's3', shape: 'self', range: 7, fx: [{ k: 'area', at: 'self', r: 7, dmg: 90, up: 40, ratio: 0.5, st: [{ t: 'slow', d: 1.5, v: 0.35 }], vis: 'slam', heavy: true }], ai: { use: 'burst', max: 6 }, snd: 'slam', warn: true, move: 0 }),
      sk({ id: 'rampage', name: 'Càn Quét', desc: '', cd: 22, mana: 80, cast: 0.95, clip: 'r', shape: 'line', range: 30, w: 4.4, fx: [{ k: 'dash', dist: 30, speed: 27, dmg: 170, up: 80, ratio: 0.6, r: 2.5, lift: 1.1, vis: 'rampage', heavy: true }], ai: { use: 'engage', min: 5, max: 26 }, snd: 'rumble', warn: true, move: 0 }),
    ],
  },
};
export const PLAYABLE: string[] = ['kaze', 'kitsu', 'dyna', 'piston', 'valor'];
export type PlayableId = (typeof PLAYABLE)[number];

export interface ItemDef { id: string; name: string; desc: string; cost: number; atk?: number; hp?: number; armor?: number; ms?: number; as?: number; ls?: number; cdr?: number; crit?: number; amp?: number; mana?: number; regen?: number; chain?: boolean }
export const ITEMS: ItemDef[] = [
  { id: 'pencil', name: 'Bút Chì Vót Nhọn', desc: '+28 sát thương', cost: 420, atk: 28 },
  { id: 'eraser', name: 'Cục Tẩy Hút Máu', desc: 'Đòn đánh hồi 14% sát thương gây ra', cost: 450, ls: 0.14, atk: 8 },
  { id: 'tape', name: 'Giày Băng Keo', desc: '+14% tốc độ chạy', cost: 300, ms: 0.14 },
  { id: 'cover', name: 'Bìa Cứng', desc: '+38 giáp', cost: 350, armor: 38 },
  { id: 'hourglass', name: 'Đồng Hồ Cát', desc: 'Kỹ năng hồi nhanh hơn 20%', cost: 480, cdr: 0.2 },
  { id: 'case', name: 'Hộp Bút Sắt', desc: '+320 máu', cost: 400, hp: 320 },
  { id: 'compass', name: 'Com-pa Sắc', desc: '+25% tỉ lệ chí mạng', cost: 500, crit: 0.25 },
  { id: 'ruler', name: 'Thước Kẻ Điện', desc: '+28% tốc đánh, đòn đánh phóng tia điện lan', cost: 550, as: 0.28, chain: true },
  { id: 'inkwell', name: 'Lọ Mực Xanh', desc: '+250 mana, hồi mana và máu nhanh hơn', cost: 280, mana: 250, regen: 5 },
  { id: 'lens', name: 'Kính Lúp', desc: 'Kỹ năng gây thêm 28% sát thương', cost: 520, amp: 0.28 },
];
export const MAX_LEVEL = 10, ULT_LEVEL = 4;
export const xpFor = (lvl: number) => 130 + lvl * 85;
export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFF: Record<Difficulty, { name: string; hp: number; dmg: number; react: number; dodge: number; aim: number; score: number; cdr: number }> = {
  easy: { name: 'Dễ', hp: 0.72, dmg: 0.58, react: 0.42, dodge: 0.22, aim: 0.45, score: 0.8, cdr: 0 },
  normal: { name: 'Vừa', hp: 1, dmg: 0.9, react: 0.26, dodge: 0.5, aim: 0.75, score: 1, cdr: 0 },
  hard: { name: 'Khó', hp: 1.25, dmg: 1.2, react: 0.14, dodge: 0.8, aim: 1, score: 1.35, cdr: 0.15 },
};
