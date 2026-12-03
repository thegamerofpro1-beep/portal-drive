# Penerbitan portal dengan Vercel, Supabase dan Google Drive

Vercel menyediakan laman dan API. Akaun Supabase alternatif menyediakan pangkalan data PostgreSQL. Google Drive menyimpan dokumen dalam folder persendirian yang dicipta oleh portal. Pelawat boleh melihat laman utama, manakala API mengesahkan sesi dan peranan sebelum memberikan dokumen. Pengguna portal menggunakan kata laluan portal seperti biasa.

## Had perkhidmatan

- Portal mengehadkan koleksi baharu kepada **9 GB**. Akaun Google peribadi mempunyai sehingga 15 GB yang dikongsi dengan Gmail dan Google Photos. Akaun sekolah tertakluk pada had organisasi. Kapasiti sebenar yang tersedia bergantung pada ruang kosong akaun pemilik folder. [Storan Google](https://support.google.com/googleone/answer/9312312)
- Setiap fail dihadkan kepada **4 MB** bagi memberi ruang kepada borang dalam had permintaan Vercel. [Had fungsi Vercel](https://vercel.com/docs/functions/limitations)
- Supabase Free merangkumi pangkalan data sehingga 500 MB dan boleh menjeda projek selepas seminggu tidak aktif. Vercel Hobby tertakluk pada syarat penggunaan peribadi dan bukan komersial. [Pelan Supabase](https://supabase.com/pricing) · [Terma Vercel](https://vercel.com/legal/terms)

## Sambungkan Google Drive

1. Dalam Google Cloud Console, pilih projek yang akan diurus oleh pemilik portal. Aktifkan **Google Drive API**. Semak konfigurasi persetujuan Google Auth Platform. Jika organisasi membenarkannya, gunakan jenis pengguna **Internal** untuk akaun sekolah. Bagi aplikasi **External**, semak keperluan penerbitan Google sebelum penggunaan berterusan. Token Drive untuk aplikasi External dalam status Testing biasanya tamat selepas tujuh hari. [Persediaan Google Workspace](https://developers.google.com/workspace/guides/get-started) · [Tempoh token OAuth](https://developers.google.com/identity/protocols/oauth2)
2. Cipta klien OAuth jenis **Desktop app** dan muat turun konfigurasi JSON ke folder persendirian di luar projek. Dari folder portal, jalankan arahan berikut menggunakan laluan sebenar fail tersebut.

   ```sh
   npm ci
   npm run drive:connect -- "LALUAN_FAIL_OAUTH_JSON"
   ```

3. Buka pautan yang dipaparkan dalam pelayar pada komputer yang sama. Pilih akaun Google yang akan memiliki folder dan semak permintaan akses `drive.file`. Skrip menggunakan halaman pulang setempat dan mencipta folder milik akaun tersebut dalam My Drive. Ia menyemak bahawa folder hanya boleh diakses oleh pemilik dan menyimpan konfigurasi di `.env.drive.local`. Simpan fail ini secara persendirian dan kekalkan tetapan perkongsian folder sebagai **Restricted**. [OAuth Desktop app](https://developers.google.com/identity/protocols/oauth2/native-app) · [Skop Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
4. Jika perlu menyambung semula, simpan salinan persendirian fail konfigurasi yang lama di luar projek. Jalankan skrip dengan akaun Google dan klien OAuth yang sama. Sediakan ID folder lama sebagai pembolehubah setempat `GOOGLE_DRIVE_FOLDER_ID` supaya skrip menyambung semula folder tersebut.

## Sediakan Supabase dan Vercel

1. Gunakan akaun Supabase alternatif. Cipta projek baharu dalam organisasi Free. Di **Connect → Transaction pooler**, salin rentetan sambungan dan isi kata laluan yang dikodkan untuk URL. Simpan pembolehubah `SUPABASE_DATABASE_URL` dalam fail setempat `.env.local`. [Sambungan pangkalan data Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres/)
2. Jalankan `node --env-file=.env.local scripts/setup.mjs` dari folder projek. Simpan kelayakan pentadbir awal secara persendirian. Jika pangkalan data lama sudah mempunyai rekod dokumen, pindahkan dokumen dan kemas kini padanan ID objek dahulu. Portal Google Drive menyimpan ID fail yang dijana oleh Drive dalam rekod fail.
3. Log masuk ke Vercel dan pautkan folder dengan `vercel link`. Gunakan projek baharu tanpa rangka kerja. Tambah lima pembolehubah berikut kepada tetapan pelayan **Production**. Simpan kata laluan pangkalan data, rahsia OAuth dan token penyegaran sebagai nilai rahsia.

   | Pembolehubah | Sumber |
   | --- | --- |
   | `SUPABASE_DATABASE_URL` | Rentetan Transaction pooler |
   | `GOOGLE_DRIVE_CLIENT_ID` | `.env.drive.local` |
   | `GOOGLE_DRIVE_CLIENT_SECRET` | `.env.drive.local` |
   | `GOOGLE_DRIVE_REFRESH_TOKEN` | `.env.drive.local` |
   | `GOOGLE_DRIVE_FOLDER_ID` | `.env.drive.local` |

4. Jalankan `vercel deploy --prod`. Log masuk sebagai pentadbir, muat naik fail ujian dan sahkan muat turun. Cuba pautan muat turun dalam tetingkap peribadi untuk memastikan sesi diperlukan. Gunakan **Eksport koleksi** untuk menyandarkan dokumen dan metadata.
