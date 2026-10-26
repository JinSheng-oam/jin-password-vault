export const AUTO_LOCK_MINUTES = [1, 5, 10, 15, 30, 60, 240, 480, 720, 1440]

export const desk = window.passwordDesk

export const blankAccount = (groupId) => ({
  id: '',
  rev: '',
  groupId,
  title: '',
  username: '',
  password: '',
  link: '',
  remark: '',
  tags: []
})
