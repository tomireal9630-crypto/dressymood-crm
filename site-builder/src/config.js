// Налаштування магазину. Позначене TODO — замінити перед запуском.
module.exports = {
  brand: 'VILNA',                                   // TODO: робоча назва, поки немає домену
  siteUrl: process.env.SITE_URL || 'https://vilna.example', // TODO: новий домен, без слеша в кінці
  currency: 'UAH',
  phone: '+380 00 000 00 00',                       // TODO
  phoneHref: '+380000000000',                       // TODO
  viber: 'viber://chat?number=%2B380000000000',     // TODO
  telegram: 'https://t.me/username',                // TODO
  instagram: 'https://instagram.com/username',      // TODO
  email: 'hello@vilna.example',                     // TODO
  workHours: { uk: 'Пн–Сб, 9:00–19:00', ru: 'Пн–Сб, 9:00–19:00' },
  returnDays: 14,
  shipping: { carrier: 'Nova Poshta', minDays: 1, maxDays: 3, handlingDays: 1 },
  // Ціна доставки для Google Merchant: за тарифами перевізника, платить покупець
  shippingPriceNote: { uk: 'за тарифами Нової пошти', ru: 'по тарифам Новой почты' },
  // Куди йдуть замовлення (обробляє order.php на хостингу)
  orderEndpoint: '/order.php',
  // CRM: підказки міст і відділень Нової пошти в оформленні (порожньо = звичайні поля)
  crmUrl: process.env.CRM_URL ?? 'https://crm.viollini.store',
  // Ідентифікатори аналітики — порожні = не вставляємо
  gtagId: '',        // Google Ads / GA4, напр. 'G-XXXX' або 'AW-XXXX'
  metaPixelId: '',
};
