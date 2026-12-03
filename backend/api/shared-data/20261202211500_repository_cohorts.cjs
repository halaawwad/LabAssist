// Correct Hala's university identity; preserve the existing account and group links.
exports.apply = async client => {
  if (process.env.SHARED_PROJECT_DATA !== 'true' || process.env.NODE_ENV === 'production') {
    const error = Error('Enable development shared project data');
    error.code = 'SHARED_DATA_PENDING';
    throw error;
  }
  await client.query('LOCK TABLE labassist_student.accounts IN ACCESS EXCLUSIVE MODE');
  await client.query('ALTER TABLE labassist_student.accounts DISABLE TRIGGER account_identity');
  await client.query(
    'UPDATE labassist_student.accounts SET university_number=$1,email=$2 WHERE id=$3',
    ['12217669', 's12217669@stu.najah.edu', '17f02c3a-685f-4f46-8e94-fa438c3e4ba0'],
  );
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  await client.query('ALTER TABLE labassist_student.accounts ENABLE TRIGGER account_identity');
};
