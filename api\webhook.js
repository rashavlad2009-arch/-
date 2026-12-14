// Справочник ваших книг:
// Ключ (слева) — ваш SKU (offerId) из каталога Яндекс Маркета.
// Значение (справа) — название и ссылка на скачивание с Google Диска.
const BOOKS_CATALOG = {
  'kniga-rybalka-1': {
    title: 'Энциклопедия рыбалки',
    url: 'https://drive.google.com/file/d/ВАШ_ID_ФАЙЛА_1/view?usp=sharing',
  },
  'kniga-rybalka-2': {
    title: 'Секреты зимней ловли',
    url: 'https://drive.google.com/file/d/ВАШ_ID_ФАЙЛА_2/view?usp=sharing',
  },
};

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const okResponse = () =>
    res.status(200).json({
      version: '1.0.0',
      name: 'knigi-server',
      time: new Date().toISOString(),
    });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { notificationType } = body;

    console.log('Уведомление от Маркета:', JSON.stringify(body));

    // 1. Проверка сервера при нажатии кнопки «Подключить» (PING)
    if (notificationType === 'PING') {
      return okResponse();
    }

    // 2. Обработка нового заказа (ORDER_CREATED)
    if (notificationType === 'ORDER_CREATED') {
      const { orderId, campaignId } = body;
      const apiKey = process.env.YANDEX_API_KEY;

      if (!apiKey) {
        console.error('Не задана переменная окружения YANDEX_API_KEY');
        return res.status(500).json({ error: 'Missing YANDEX_API_KEY' });
      }

      // Запрашиваем детали заказа, чтобы узнать SKU (offerId) и ID позиций
      const orderResponse = await fetch(
        `https://api.partner.market.yandex.ru/v2/campaigns/${campaignId}/orders/${orderId}`,
        {
          method: 'GET',
          headers: {
            'Api-Key': apiKey,
            'Content-Type': 'application/json',
          },
        }
      );

      if (!orderResponse.ok) {
        const errText = await orderResponse.text();
        console.error('Ошибка получения заказа:', orderResponse.status, errText);
        return res.status(502).json({ error: 'Failed to fetch order' });
      }

      const { order } = await orderResponse.json();

      if (!order || !Array.isArray(order.items)) {
        console.error('Некорректный формат заказа:', order);
        return okResponse();
      }

      // Формируем список цифровых товаров для выдачи покупателю
      const digitalItems = [];

      for (const item of order.items) {
        const book = BOOKS_CATALOG[item.offerId];

        if (!book) {
          console.warn(`Товар с SKU "${item.offerId}" не найден в BOOKS_CATALOG`);
          continue;
        }

        // Маркет требует, чтобы длина массива codes совпадала с количеством штук (item.count)
        const count = item.count || 1;
        const codes = Array(count).fill(book.url);

        digitalItems.push({
          id: item.id,
          codes,
          slip: `Спасибо за покупку книги «${book.title}»!\nСсылка для скачивания: ${book.url}`,
          activate_till: '2030-12-31',
        });
      }

      // Передаём ссылки покупателю в заказ
      if (digitalItems.length > 0) {
        const deliverResponse = await fetch(
          `https://api.partner.market.yandex.ru/v2/campaigns/${campaignId}/orders/${orderId}/deliverDigitalGoods`,
          {
            method: 'POST',
            headers: {
              'Api-Key': apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ items: digitalItems }),
          }
        );

        if (!deliverResponse.ok) {
          const deliverErr = await deliverResponse.text();
          console.error('Ошибка выдачи цифрового товара:', deliverResponse.status, deliverErr);
          return res.status(502).json({ error: 'Failed to deliver digital goods' });
        }

        console.log(`Ссылки успешно отправлены покупателю по заказу #${orderId}`);
      }

      return okResponse();
    }

    return okResponse();
  } catch (error) {
    console.error('Внутренняя ошибка сервера:', error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
};
