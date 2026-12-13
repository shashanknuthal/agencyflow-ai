from celery import Celery
from celery.signals import worker_ready
from psycopg import OperationalError
from domain import escalate

app=Celery("studio",broker="redis://redis:6379/0")
app.conf.update(
    broker_connection_retry_on_startup=True,
    worker_prefetch_multiplier=1,
    task_ignore_result=True,
    task_soft_time_limit=120,
    task_time_limit=150,
    beat_schedule={"deadlines":{"task":"check_deadlines","schedule":900,"options":{"expires":900}}},
)

@app.task(name="check_deadlines",acks_late=True,reject_on_worker_lost=True,
          autoretry_for=(OperationalError,),retry_backoff=5,retry_backoff_max=120,
          retry_jitter=True,max_retries=5)
def check_deadlines():
    return escalate()

@worker_ready.connect
def catch_up(**kwargs):
    check_deadlines.delay()
