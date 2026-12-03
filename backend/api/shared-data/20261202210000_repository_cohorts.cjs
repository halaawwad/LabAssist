// Correct Noor's display name without changing identity, credentials or memberships.
exports.apply = async client => {
  if (process.env.SHARED_PROJECT_DATA !== 'true' || process.env.NODE_ENV === 'production') {
    const error = Error('Enable development shared project data');
    error.code = 'SHARED_DATA_PENDING';
    throw error;
  }
  await client.query(
    'UPDATE labassist_student.accounts SET full_name=$1 WHERE id=$2 AND email=$3',
    ['نور عويسي', '384cd7ee-25cf-469f-97e8-27e56c7f5c04', 's12217844@stu.najah.edu'],
  );
};
