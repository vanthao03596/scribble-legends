import { touch } from '../core/screen';
export const clockText = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const num = (n: number) => Math.round(n).toLocaleString('vi-VN');
/** Hints are written for keyboard and mouse; fingers get their own wording. */
const FINGER: Record<string, string> = {
  'Né hai lần (Shift)': 'Né hai lần (nút hình người lao)',
  'Đánh hình nộm sáu lần (chuột trái)': 'Đánh hình nộm sáu lần (nút kiếm)',
  'Dùng W A S D để chạy, rê chuột để nhìn. Hãy chạy qua các vòng vàng.': 'Kéo cần bên trái để chạy, vuốt bên phải để nhìn. Hãy chạy qua các vòng vàng.',
  'Nhấn Shift để né: lúc né bạn không trúng đòn. Có hai lượt né.': 'Chạm nút hình người lao để né: lúc né bạn không trúng đòn. Có hai lượt né.',
  'Hướng tâm ngắm vào hình nộm rồi giữ chuột trái để đánh.': 'Lại gần, nhìn về phía hình nộm rồi giữ nút kiếm để đánh.',
  'Giữ rồi thả: chuột phải, Q, E và R. Chiêu cuối R mở ở cấp 4, bạn vừa được lên cấp!': 'Chạm bốn nút quanh nút kiếm để tung chiêu. Muốn tự ngắm thì giữ, kéo rồi thả. Chiêu cuối mở ở cấp 4, bạn vừa được lên cấp!',
  'Hất tung một hình nộm! Kaze, Piston tự làm được; ai cũng có thể nhấn F ở bệ lò xo xanh.': 'Hất tung một hình nộm! Kaze, Piston tự làm được; ai cũng có thể tới bệ lò xo xanh và chạm nút vừa hiện ra.',
  'Chuẩn bị! Nhấn B gần chỗ dựng trại để mở cửa hàng.': 'Chuẩn bị! Đứng gần chỗ dựng trại rồi chạm ô vàng ở cạnh dưới để mở cửa hàng.',
  'Mua đồ ngay bây giờ (B). Trận đấu bắt đầu khi bạn đánh hoặc sau vài giây.': 'Chạm ô vàng ở cạnh dưới để mua đồ ngay. Trận đấu bắt đầu khi bạn đánh hoặc sau vài giây.',
  'Cửa hàng đang mở: nhấn B. Đợt đầu tiên sắp tới.': 'Cửa hàng đang mở: chạm ô vàng ở cạnh dưới. Đợt đầu tiên sắp tới.',
};
export const say = (s: string) => (touch.on ? (FINGER[s] ?? s.replace('Nhấn R: ', 'Chạm nút chiêu cuối: ')) : s);
