'use strict';

const english = {
  'Язык': 'Language',
  'Язык интерфейса': 'Interface language',
  'Язык надписей и уведомлений Legend Track.': 'Language of Legend Track labels and notifications.',
  'Добавить трекер': 'Add tracker',
  'Уровень': 'Level',
  'Сессии': 'Sessions',
  'Уменьшить: Уровень': 'Decrease: Level',
  'Увеличить: Уровень': 'Increase: Level',
  'Уменьшить: Сессии': 'Decrease: Sessions',
  'Увеличить: Сессии': 'Increase: Sessions',
  'Повысить уровень': 'Level up',
  'Всего ': 'Total ',
  'сессий: ': 'sessions: ',
  'Настройки уровней': 'Level settings',
  'Всего сессий': 'Total sessions',
  'Сбросить счётчики': 'Reset counters',
  'Уменьшить всего сессий': 'Decrease total sessions',
  'Увеличить всего сессий': 'Increase total sessions',
  'Добавить уровень': 'Add level',
  'Стандартно': 'Standard',
  'Стандартные значения': 'Standard values',
  'Сохранить': 'Save',
  'Сохранить настройки': 'Save settings',
  'Отмена': 'Cancel',
  'Переместить уровень': 'Move level',
  'Уменьшить порог сессий': 'Decrease session milestone',
  'Увеличить порог сессий': 'Increase session milestone',
  'Удалить уровень': 'Delete level',
  'Сессии должны быть целым числом от 0': 'Sessions must be a non-negative integer',
  'Всего сессий должно быть целым числом от 0': 'Total sessions must be a non-negative integer',
  'Всего сессий не может быть меньше текущих сессий': 'Total sessions cannot be less than current sessions',
  'Название уровня не должно быть пустым': 'Level name cannot be empty',
  'Следующий уровень не настроен': 'The next level is not configured',
  'Данные Legend Track повреждены': 'Legend Track data is invalid',
  'Достигнут предел точного счётчика сессий': 'The session counter has reached its safe integer limit',
  'Неизвестное действие Legend Track': 'Unknown Legend Track action',
  'Уровни изменились в заметке. Откройте настройки заново': 'Levels have changed in the note. Reopen settings',
  'Счётчики изменились в заметке. Откройте настройки заново': 'Counters have changed in the note. Reopen settings',
  'Положение трекера изменилось. Обновите отображение заметки': 'The tracker position has changed. Refresh the note view',
  'Не удалось однозначно найти трекер. Обновите отображение заметки': 'The tracker could not be located unambiguously. Refresh the note view',
  'Заметка трекера закрыта': 'The tracker note is closed',
  'Трекер изменён или удалён. Обновите отображение заметки': 'The tracker has been changed or deleted. Refresh the note view',
  'Legend Track отключён': 'Legend Track is disabled',
  'Заметка трекера изменилась': 'The tracker note has changed',
  'Не удалось сохранить язык': 'Could not save the language'
};

function translate(language, text) {
  return language === 'en' && Object.prototype.hasOwnProperty.call(english, text) ? english[text] : text;
}

module.exports = { translate };
