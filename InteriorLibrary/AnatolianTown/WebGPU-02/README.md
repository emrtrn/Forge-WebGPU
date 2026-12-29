# Anadolu apartmanı · Pileli tül ve fon perde

Forge-WebGPU kökünde `node InteriorLibrary/AnatolianTown/WebGPU-02/preview/server.mjs` komutuyla çalışır. WebGPU destekli masaüstü tarayıcıda açın.

[Gündüz](http://127.0.0.1:5731/?level=content/levels/Windows&view=Cephe&hour=10) · [Akşam](http://127.0.0.1:5731/?level=content/levels/Windows&view=Cephe&hour=19.4) · [Geç saat](http://127.0.0.1:5731/?level=content/levels/Windows&view=Cephe&hour=23.8) · [Salon yakından](http://127.0.0.1:5731/?level=content/levels/Windows&view=Salon&hour=10)

`hour` ondalık saattir. Örneğin `19.4` saat 19.24 anlamına gelir. Kamera için `view` değerleri Cephe, CepheYakin, Sokak, Salon, Geleneksel, Mutfak, YatakOdasi ve Bakkal.

Konutlarda fonlar güneş alçalırken kapanır. Pile ve ışık geçirgenliği mevcut tül dokusu üzerinden hesaplanır. Daire aydınlatması perdenin arkasındaki eşyaları göstermez. Bakkal çalışma saatlerinde vitrinini açık tutar.

Sunucu proje kopyasını `.forge-cache` altında açar. Yalnızca bu sunucu `preview/curtain.ts` dosyasını pencere malzemesi olarak kullanır. Bu önizleme kendi GLB dosyası, iki iç mekân atlası ve depodaki içerik paketleriyle çalışır. PB6 kaynaklarına değişiklik uygulanmaz.
