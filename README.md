# DEVHAI Pimple Simulator
Game nặn mụn 3D chơi tự do, chạy trên trình duyệt PC và điện thoại bằng Three.js / WebGL2.

## Chạy
Cần Node.js 18 trở lên. Không cần `npm install`.

- Windows: bấm đúp `start.bat`
- macOS / Linux: `./start.sh`
- Hoặc: `npm start`, rồi mở http://localhost:5173

Không mở thẳng `index.html`: trình duyệt chặn module và texture khi chạy qua `file://`.

## Bản .exe cho Windows
`DEVHAI-Pimple-Simulator.exe` chạy một file, không cần cài đặt, không cần Node.js hay mạng. Phím F11 bật toàn màn hình.

Tự đóng gói lại sau khi sửa code: `npm install`, rồi `npm run build:win`. File nằm trong `release/`. Chạy thử không đóng gói: `npm run app`. Vỏ ứng dụng nằm ở `desktop/main.cjs`.

## Bản .ipa cho iPhone, iPad (iOS 16.4 trở lên)
Apple chỉ cho build bằng Xcode trên macOS. Không có máy Mac thì dùng GitHub Actions:

1. Tạo repository mới trên github.com, tải toàn bộ nội dung bên trong thư mục này lên, gồm cả `.github`.
2. Mở tab **Actions**, chọn **Build IPA**, bấm **Run workflow**.
3. Chờ chạy xong, tải mục **DEVHAI-ipa** ở cuối trang kết quả và giải nén ra `DEVHAI-unsigned.ipa`.

Có máy Mac: cài Xcode, Node.js, XcodeGen (`brew install xcodegen`) rồi chạy `./ios/build-ipa.sh`.

File `.ipa` này chưa ký. Muốn cài lên máy, ký bằng Apple ID của bạn, ví dụ qua Sideloadly. Apple ID miễn phí phải ký lại sau 7 ngày. Lên TestFlight hoặc App Store cần tài khoản Apple Developer trả phí.

## Build web
`npm run build` tạo thư mục `dist/`. Đưa nguyên thư mục này lên host tĩnh bất kỳ (Netlify, Nginx, itch.io).

## Điều khiển
| Thao tác | Chuột / phím | Cảm ứng |
|---|---|---|
| Dùng dụng cụ | Giữ chuột trái trên mặt | Chạm giữ trên mặt |
| Xoay | Chuột phải, hoặc kéo ngoài mặt | Kéo ngoài mặt, hoặc hai ngón |
| Phóng to | Con lăn | Chụm hai ngón |
| Tăng, giảm lực khi đang ép | Kéo xuống / lên, hoặc con lăn | Kéo xuống / lên |
| Chọn dụng cụ | 1 đến 9 | Chạm |
| Đổi góc máy / nốt kế tiếp / đổi khách / ẩn giao diện | V / F / N / H | Nút trên màn hình |

Mụn bọc, mụn đầu trắng và mụn thịt kín miệng: chích kim trước, hoặc xông hơi, rồi nặn sẽ nhẹ lực hơn.

## Physics
- Vùng da 5,6 cm quanh điểm thao tác là một tấm mô mềm 80 x 80 hạt, mỗi hạt chuyển vị theo ba chiều và được tính 4 lần mỗi khung hình (`src/softbody.js`).
- Lực đàn hồi cứng dần theo biến dạng, da bị dồn thì phồng lên, chỗ lõm đẩy vành da xung quanh lên, vết hằn tan dần sau khi thả. Mũi, trán, hốc mắt có lớp mô mỏng nên cứng hơn má.
- Dụng cụ có hình va chạm riêng (viên nang, vòng, lưỡi, đĩa). Độ lún và độ khép được giải theo cân bằng giữa lực tay và phản lực của da (`src/contact.js`), nên dụng cụ không xuyên qua mặt.
- Mỗi nốt có độ cứng, độ bền vỏ và áp suất riêng. Áp suất tính từ độ nén thật của mô ngay tại nốt mụn, nên ép lệch tâm sẽ kém hiệu quả.
- Nếp gấp nhỏ khi da bị dồn chạy bằng WebGPU compute ở lưới 256 x 256; trình duyệt không có WebGPU thì chạy trên CPU ở lưới 112 x 112 (`src/fine.js`). Phần dựng hình vẫn là WebGL2.

## Biểu cảm
- 40 blendshape tách trái/phải trong `assets/head.glb`, điều khiển bởi 23 nhóm cơ có tốc độ co và giãn riêng (`src/face.js`).
- Lực, độ đau, vị trí chạm và kết quả nặn quyết định cơ nào co, bên nào co mạnh hơn.
- AnimationMixer phát các cử động vô thức: chớp mắt, nuốt, mím môi, nhướng mày, thở dài. Mắt có cố định nhìn, liếc nhanh và rung nhỏ; mí trượt theo nhãn cầu.
- SkinnedMesh với ba xương đầu, cổ, ngực; hơi thở nâng ngực và vai.

## Cấu trúc
| File | Vai trò |
|---|---|
| `src/skin.js` | Shader da: tán xạ dưới da theo từng kênh màu, xuyên sáng, hai lớp bóng, lỗ chân lông, biến dạng mụn |
| `src/head.js` | Dựng khuôn mặt từng khách, chia lưới Catmull-Clark, mắt, lông mi, lông mày, râu, lông tơ, mũ, áo choàng |
| `src/softbody.js` | Mô mềm: đàn hồi, thể tích, ma sát, va chạm |
| `src/contact.js` | Lực tay, lực cản và tư thế dụng cụ |
| `src/fine.js` | Nếp gấp nhỏ (WebGPU hoặc CPU) |
| `src/face.js` | Cơ mặt, mắt, hơi thở, phản xạ |
| `src/hands.js` | Bàn tay đeo găng có xương |
| `src/sim.js` | Áp suất nốt mụn, vỡ, sợi nhân mụn (Verlet), dịch, máu, quá trình lành |
| `src/tools.js` | Mô hình và chuyển động dụng cụ |
| `src/clinic.js` | Phòng khám và đèn |
| `src/post.js` | AO và bóng tiếp xúc dò tia không gian màn hình, DoF, bloom, tông màu |
| `src/audio.js` | Âm thanh ASMR tổng hợp trực tiếp |
| `src/clients.js` | Danh sách khách: sửa hoặc thêm khách tại đây |
| `src/main.js`, `src/ui.js` | Vòng lặp, camera, nhập liệu, giao diện |
| `pipeline/` | Script Python đã dùng để tạo `assets/` |

## Đồ họa
Bốn mức trong Cài đặt: Thấp, Vừa, Cao (mặc định trên PC), Siêu thực. Nếu dưới 24 fps liên tục, game tự hạ một mức cho đến khi bạn tự chọn.

WebGL2 không có ray tracing phần cứng. Bản này dùng dò tia không gian màn hình cho bóng tiếp xúc và AO, cùng ánh sáng gián tiếp hai lần nảy chụp từ chính căn phòng.

## Tạo lại assets (không bắt buộc)
Python 3 với numpy, scipy, numba, opencv-python. Trong `pipeline/`, đặt `src_assets/ict` (clone github.com/ICT-VGL/ICT-FaceKit) và `src_assets/lps` (thư mục LeePerrySmith trong examples/models/gltf của three.js), rồi chạy: `register.py`, `bake.py`, `finish.py`, `extras.py`, `export_glb.py`, `wrinkles.py`, `hand.py` (cần thêm gói npm `@webxr-input-profiles/assets` giải nén vào `pipeline/hand/package`).
