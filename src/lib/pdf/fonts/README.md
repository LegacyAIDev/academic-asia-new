Noto Sans TC (variable weight), from google/fonts (ofl/notosanstc), SIL Open Font Licence 1.1.

Loaded into headless Chromium on Vercel before each PDF render (render-document-pdf.ts):
the serverless Chromium has no Chinese fonts, so Chinese text otherwise prints blank.
Each PDF route lists this folder in next.config.ts outputFileTracingIncludes.
