import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

const today = (language: 'spanish' | 'english', total: number) => ({
  language, deck: `Languages::${language === 'spanish' ? 'Spanish' : 'English'}`,
  new: total, learning: 0, review: 0, total,
});

describe('Language Trainer', () => {
  beforeEach(() => {
    sessionStorage.clear();
    document.cookie = 'ankiweb_csrf=csrf-test; path=/';
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.includes('/api/today?language=spanish')) return Response.json(today('spanish', 2));
      if (path.includes('/api/today?language=english')) return Response.json(today('english', 0));
      if (path.includes('/api/lesson-cards/receipts')) return Response.json([]);
      if (path.includes('/api/lesson-cards/batch')) {
        const request = JSON.parse(String(init?.body));
        const committed = request.commit === true;
        const summary = {
          added: committed ? 1 : 0,
          would_add: committed ? 0 : 1,
          updated_metadata: 0,
          would_update_metadata: 0,
          duplicates: 1,
          error_count: 0,
        };
        return Response.json({
          mode: committed ? 'commit' : 'preview',
          lesson: request.lesson,
          summary,
          ...summary,
          items: [
            { index: 1, status: committed ? 'added' : 'would_add', model: 'Personal Error', deck: 'Languages::Spanish' },
            { index: 2, status: 'skipped_duplicate', model: 'Listening Dictation', deck: 'Languages::Spanish' },
          ],
          errors: [],
          receipt_id: committed ? 'receipt-1234567890' : null,
        });
      }
      if (path.includes('/api/review/next')) return Response.json({
        token: 'token-1', expires_in_seconds: 1200, language: 'spanish', card_id: 1, note_id: 2,
        question: { kind: 'vocabulary_production', prompt_html: 'воспользоваться возможностью',
          instruction: '', input_required: true, audio_urls: [], tts_locale: null },
      });
      if (path.includes('/check')) return Response.json({
        token: 'token-1', correct: true, diff_html: '<span>aprovechar</span>',
        back: { fields: { Answer: 'aprovechar', Example: 'Hay que aprovechar esta oportunidad.',
          OriginalError: 'incorrect source phrase' }, audio_urls: [] },
      });
      if (path.includes('/answer')) return Response.json({ answered: true, card_id: 1, rating: 'good', next: null });
      return new Response(null, { status: 500 });
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('loads Today and starts a language session', async () => {
    render(<App />);
    expect(await screen.findByText('Испанский')).toBeInTheDocument();
    expect(screen.getByText('2', { selector: '.total' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Настройки Anki' })).toHaveAttribute('href', '/settings');
    fireEvent.click(screen.getByRole('button', { name: /продолжить/i }));
    expect(await screen.findByText('воспользоваться возможностью')).toBeInTheDocument();
    expect(screen.queryByText('aprovechar')).not.toBeInTheDocument();
  });

  it('checks typed input before it enables explicit ratings', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /продолжить/i }));
    const input = await screen.findByRole('textbox', { name: 'Ваш ответ' });
    fireEvent.change(input, { target: { value: 'aprovechar' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Hay que aprovechar esta oportunidad.')).toBeInTheDocument();
    expect(screen.queryByText('incorrect source phrase')).not.toBeInTheDocument();
    expect(screen.queryByText(/исходная ошибка/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /знаю/i })).toBeEnabled();
    const checkCall = vi.mocked(fetch).mock.calls.find(([input]) => String(input).includes('/check'));
    expect(new Headers(checkCall?.[1]?.headers).get('X-CSRF-Token')).toBe('csrf-test');
    fireEvent.keyDown(window, { key: '3' });
    expect(await screen.findByText('Сессия завершена')).toBeInTheDocument();
    const answerCall = vi.mocked(fetch).mock.calls.find(([input]) => String(input).includes('/answer'));
    expect(JSON.parse(String(answerCall?.[1]?.body))).toEqual({
      rating: 'good', continue_session: true,
    });
  });

  it('does not advance when the answer request fails', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.includes('/api/today?language=spanish')) return Response.json(today('spanish', 1));
      if (path.includes('/api/today?language=english')) return Response.json(today('english', 0));
      if (path.includes('/api/review/next')) return Response.json({
        token: 'safe-token', expires_in_seconds: 1200, language: 'spanish', card_id: 1, note_id: 2,
        question: { kind: 'vocabulary_recognition', prompt_html: 'aprovechar', instruction: '',
          input_required: false, audio_urls: [], tts_locale: null },
      });
      if (path.includes('/check')) return Response.json({ token: 'safe-token', correct: null, diff_html: null,
        back: { fields: { Translation: 'воспользоваться' }, audio_urls: [] } });
      if (path.includes('/answer')) throw new TypeError('offline');
      throw new Error('unexpected');
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /продолжить/i }));
    fireEvent.click(await screen.findByRole('button', { name: /показать ответ/i }));
    fireEvent.click(await screen.findByRole('button', { name: /знаю/i }));
    expect(await screen.findByText(/результат не подтверждён/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('воспользоваться')).toBeInTheDocument());
  });

  it('previews a lesson batch before the explicit import', async () => {
    render(<App />);
    await screen.findByText('Испанский');
    fireEvent.click(screen.getByRole('button', { name: 'Импорт урока' }));
    expect(await screen.findByRole('heading', { name: 'Карточки из урока' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Проверить без изменений' }));
    expect(await screen.findByText('План готов')).toBeInTheDocument();
    expect(screen.getByText('Будет добавлена')).toBeInTheDocument();
    expect(screen.getByText('Дубликат пропущен')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Импортировать 1' }));
    expect(await screen.findByText('Импорт завершён')).toBeInTheDocument();
    expect(screen.getByText(/receipt-12/i)).toBeInTheDocument();

    const calls = vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes('/lesson-cards/batch'));
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[0][1]?.body)).commit).toBe(false);
    expect(JSON.parse(String(calls[1][1]?.body)).commit).toBe(true);
  });

  it('ends at the planned total even when Anki can return another learning card', async () => {
    const repeatedCard = (token: string) => ({
      token, expires_in_seconds: 1200, language: 'spanish', card_id: 1, note_id: 2,
      question: { kind: 'vocabulary_recognition', prompt_html: 'aprovechar', instruction: '',
        input_required: false, audio_urls: [], tts_locale: null },
    });
    let answerNumber = 0;
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.includes('/api/today?language=spanish')) return Response.json(today('spanish', 2));
      if (path.includes('/api/today?language=english')) return Response.json(today('english', 0));
      if (path.includes('/api/review/next')) return Response.json(repeatedCard('token-1'));
      if (path.includes('/check')) return Response.json({
        token: answerNumber ? 'token-2' : 'token-1', correct: null, diff_html: null,
        back: { fields: { Translation: 'воспользоваться' }, audio_urls: [] },
      });
      if (path.includes('/answer')) {
        answerNumber += 1;
        return Response.json({
          answered: true, card_id: 1, rating: 'again', next: repeatedCard(`token-${answerNumber + 1}`),
        });
      }
      if (path.includes('/api/lesson-cards/receipts')) return Response.json([]);
      throw new Error(`unexpected request: ${path} ${String(init?.method)}`);
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /продолжить/i }));
    fireEvent.click(await screen.findByRole('button', { name: /показать ответ/i }));
    fireEvent.click(await screen.findByRole('button', { name: /не вспомнила/i }));
    expect(await screen.findByLabelText('Карточка 2 из 2')).toHaveTextContent('2 / 2');
    fireEvent.click(screen.getByRole('button', { name: /показать ответ/i }));
    fireEvent.click(await screen.findByRole('button', { name: /не вспомнила/i }));

    expect(await screen.findByText('Сессия завершена')).toBeInTheDocument();
    expect(screen.getByText('2 из 2 ответов записаны в Anki.')).toBeInTheDocument();
    const answerCalls = vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes('/answer'));
    expect(answerCalls).toHaveLength(2);
    expect(JSON.parse(String(answerCalls[0][1]?.body)).continue_session).toBe(true);
    expect(JSON.parse(String(answerCalls[1][1]?.body)).continue_session).toBe(false);
  });

  it('hides the import form when the server rejects the session', async () => {
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) =>
      String(input).includes('/api/lesson-cards/receipts')
        ? Response.json({ detail: 'authentication required' }, { status: 401 })
        : Response.json(today(String(input).includes('english') ? 'english' : 'spanish', 0)));
    render(<App />);
    await screen.findByLabelText('План на сегодня загружен');
    fireEvent.click(screen.getByRole('button', { name: 'Импорт урока' }));
    expect(await screen.findByRole('heading', { name: 'Требуется авторизация' })).toBeInTheDocument();
    expect(screen.queryByText('Новый импорт')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Перейти к входу' })).toHaveAttribute('href', '/login');
  });
});
