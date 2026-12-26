import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://lhzpukkzzalhnrmolckm.supabase.co'
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxoenB1a2t6emFsaG5ybW9sY2ttIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQzNjU5OTIsImV4cCI6MjA5OTk0MTk5Mn0.-tLwDPcxB61EYuXs8iu05DeZA5wSi1IFxiSeZygka0g'

// 서버가 끝내 대답하지 않으면 15초 뒤에 그만두고 오류로 돌려준다. 그래야 '불러오는 중'에서 멈추지 않는다
export const supabase = createClient(supabaseUrl, supabaseAnonKey, { db: { timeout: 15000 } })

// DB는 한 번에 1000줄까지만 주므로 나눠서 모두 받는다. together는 한꺼번에 받을 묶음 수
export const fetchAll = async (makeQuery, together = 1) => {
  const rows = [];
  while (true) {
    const from = rows.length;
    const pages = await Promise.all(Array.from({ length: together }, (_, i) => makeQuery().range(from + i * 1000, from + i * 1000 + 999)));
    for (const { data, error } of pages) {
      if (error) throw error;
      rows.push(...data);
    }
    if (pages[together - 1].data.length < 1000) return rows;
  }
};
