// Dev-only helper: generate sample JPEGs with full EXIF (dates, camera
// settings, GPS) so the scanner and app can be demoed without real photos.
// Not part of the shipped app. Run: node gen-samples.mjs
import sharp from 'sharp';
import piexif from 'piexifjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';

function dmsRationals(dec) {
  const abs = Math.abs(dec);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = Math.round((minFloat - min) * 60 * 100);
  return [[deg, 1], [min, 1], [sec, 100]];
}

const samples = [
  { name:'beach-sunset.jpg', r:250,g:160,b:90, desc:'Sunset at the beach',
    make:'Canon', model:'Canon EOS R5', lens:'RF50mm F1.2 L USM',
    date:'2023:07:14 19:42:10', fnum:[8,1], iso:100, focal:[50,1], exp:[1,250],
    lat:49.2827, lon:-123.1207 },
  { name:'mountain-hike.jpg', r:110,g:150,b:120, desc:'Trail to the summit',
    make:'Apple', model:'iPhone 14 Pro', lens:'iPhone 14 Pro back camera',
    date:'2024:09:02 08:15:00', fnum:[18,10], iso:64, focal:[69,10], exp:[1,1200],
    lat:50.1163, lon:-122.9574 },
  { name:'city-night.jpg', r:40,g:40,b:80, desc:'Downtown after dark',
    make:'SONY', model:'ILCE-7M4', lens:'FE 24mm F1.4 GM',
    date:'2024:12:20 22:05:33', fnum:[28,10], iso:3200, focal:[24,1], exp:[1,60],
    lat:49.2820, lon:-123.1171 },
  { name:'portrait.jpg', r:200,g:180,b:170, desc:'Studio portrait',
    make:'NIKON', model:'NIKON Z6', lens:'NIKKOR Z 85mm f/1.8 S',
    date:'2023:03:11 14:30:00', fnum:[14,10], iso:200, focal:[85,1], exp:[1,200],
    lat:null, lon:null },
];

await fs.mkdir('public/photos', { recursive: true });

for (const s of samples) {
  const w = 1600, h = 1067;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="100%" height="100%" fill="rgb(${s.r},${s.g},${s.b})"/>
    <circle cx="${w*0.72}" cy="${h*0.32}" r="150" fill="rgba(255,255,255,0.30)"/>
    <text x="60" y="${h-70}" font-family="sans-serif" font-size="72" fill="rgba(255,255,255,0.9)">${s.name.replace('.jpg','')}</text>
  </svg>`;
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();

  const zeroth = {
    [piexif.ImageIFD.Make]: s.make,
    [piexif.ImageIFD.Model]: s.model,
    [piexif.ImageIFD.ImageDescription]: s.desc,
    [piexif.ImageIFD.Software]: 'photo-index sample generator',
  };
  const exif = {
    [piexif.ExifIFD.DateTimeOriginal]: s.date,
    [piexif.ExifIFD.DateTimeDigitized]: s.date,
    [piexif.ExifIFD.FNumber]: s.fnum,
    [piexif.ExifIFD.ISOSpeedRatings]: s.iso,
    [piexif.ExifIFD.FocalLength]: s.focal,
    [piexif.ExifIFD.ExposureTime]: s.exp,
    [piexif.ExifIFD.LensModel]: s.lens,
  };
  const gps = {};
  if (s.lat != null && s.lon != null) {
    gps[piexif.GPSIFD.GPSLatitudeRef] = s.lat >= 0 ? 'N' : 'S';
    gps[piexif.GPSIFD.GPSLatitude] = dmsRationals(s.lat);
    gps[piexif.GPSIFD.GPSLongitudeRef] = s.lon >= 0 ? 'E' : 'W';
    gps[piexif.GPSIFD.GPSLongitude] = dmsRationals(s.lon);
  }

  const exifStr = piexif.dump({ '0th': zeroth, Exif: exif, GPS: gps });
  const withExif = piexif.insert(exifStr, jpeg.toString('binary'));
  await fs.writeFile(path.join('public/photos', s.name), Buffer.from(withExif, 'binary'));
  console.log('wrote', s.name);
}
