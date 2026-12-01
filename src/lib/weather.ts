import { WeatherData } from '@/types';
import { leituraRecente } from '@/lib/freshness';

const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=-22.4258&longitude=-45.4528&current=precipitation,rain,showers&hourly=precipitation_probability,precipitation&past_days=1&forecast_days=2&timezone=America%2FSao_Paulo&timeformat=unixtime';

let weatherCache: { expires: number; data: WeatherData | null } = { expires: 0, data: null };

function statusFor(rain: number, probability: number): 'normal' | 'atencao' | 'vermelho' {
  if (rain >= 15 || (rain >= 8 && probability >= 70)) return 'vermelho';
  if (rain >= 5 || probability >= 60) return 'atencao';
  return 'normal';
}

function getMessage(status: 'normal' | 'atencao' | 'vermelho'): string {
  switch (status) {
    case 'vermelho':
      return 'Chuva intensa ou previsão elevada. Evite áreas alagáveis e acompanhe a Defesa Civil.';
    case 'atencao':
      return 'Condições de atenção para chuva. Evite atravessar ruas alagadas e acompanhe atualizações.';
    default:
      return 'Sem indicativo meteorológico elevado no momento. Continue atento aos comunicados oficiais.';
  }
}

export async function fetchWeather(): Promise<WeatherData> {
  const now = Date.now();
  if (weatherCache.data && now < weatherCache.expires && leituraRecente(weatherCache.data.observedAt, now)) {
    return weatherCache.data;
  }

  try {
    const response = await fetch(WEATHER_URL, {
      signal: AbortSignal.timeout(7000),
      cache: 'no-store',
      headers: { 'User-Agent': 'AlertaEnchentesItajuba/1.0' },
    });

    if (!response.ok) {
      throw new Error(`Open-Meteo respondeu ${response.status}`);
    }

    const raw = await response.json();
    const currentTime = raw.current?.time;
    const rain = raw.current?.precipitation;
    if (!Number.isSafeInteger(currentTime) || !Number.isFinite(currentTime * 1000) ||
        Math.abs(currentTime * 1000) > 8.64e15 || typeof rain !== 'number' || !Number.isFinite(rain) || rain < 0) {
      throw new Error('Open-Meteo retornou uma estimativa sem valor ou horário válido');
    }
    const observedAt = new Date(currentTime * 1000).toISOString();
    if (!leituraRecente(observedAt, Date.now())) {
      throw new Error('Open-Meteo não retornou uma estimativa recente');
    }
    const hours: number[] = raw.hourly?.time || [];
    const hourEnd = Math.floor(currentTime / 3600) * 3600;
    const lastHourRain = raw.hourly?.precipitation?.[hours.indexOf(hourEnd)];
    const rainLastHour = typeof lastHourRain === 'number' && Number.isFinite(lastHourRain) && lastHourRain >= 0
      ? { rainMm: lastHourRain, endedAt: new Date(hourEnd * 1000).toISOString() }
      : undefined;
    const nextHours = hours.map((hour, index) => ({ hour, index }))
      .filter(({ hour }) => hour >= currentTime && hour < currentTime + 21600);

    const probability = Math.max(
      0,
      ...nextHours.map(({ index }) => raw.hourly?.precipitation_probability?.[index]).filter(Number.isFinite)
    );
    const nextRain = Math.max(
      0,
      ...nextHours.map(({ index }) => raw.hourly?.precipitation?.[index]).filter(Number.isFinite)
    );
    const status = statusFor(rain, probability);

    const data: WeatherData = {
      provider: 'Open-Meteo',
      location: 'Itajubá, MG',
      observedAt,
      fetchedAt: new Date().toISOString(),
      rainMm: rain,
      rainLastHour,
      next6hMaxRainMm: nextRain,
      next6hMaxProbability: probability,
      status,
      message: getMessage(status),
      disclaimer: 'Estimativa meteorológica automatizada; não mede o nível dos rios e não substitui alertas oficiais.',
    };

    weatherCache = { data, expires: now + 10 * 60 * 1000 };
    return data;
  } catch (err) {
    throw new Error(`Não foi possível consultar a previsão agora. ${(err as Error).message}`);
  }
}
