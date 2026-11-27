# DoodStream Resolver — Vercel

## النشر
    npm i -g vercel
    cd doodstream-vercel
    vercel --prod

## الاستخدام
    https://YOUR-APP.vercel.app/?url=https://dood.to/d/xxxxxxxx
    &subs=1       إرجاع الترجمات
    &redirect=1   تحويل مباشر

## ملاحظات
- قد تحجب Dood عناوين IP الخاصة بـ Vercel (403/502).
- الرابط النهائي يحتاج ترويسة Referer (موجودة في حقل headers).
- التوكن قصير العمر، لا تخزّن الرابط طويلًا.
- خطة Hobby: مدة التنفيذ القصوى 10 ثوانٍ؛ عدّل maxDuration حسب خطتك.
