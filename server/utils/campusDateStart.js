const campusDateTime = require('./campusTime');

const campusDateStart = (date) => {
  const targetWallTime = Date.parse(`${date}T00:00:00Z`);
  let guess = new Date(targetWallTime);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = campusDateTime(guess);
    const actualWallTime = Date.parse(`${current.date}T${current.time}:00Z`);
    guess = new Date(guess.getTime() + targetWallTime - actualWallTime);
  }
  return guess;
};

module.exports = campusDateStart;
