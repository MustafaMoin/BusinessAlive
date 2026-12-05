import asyncio, asyncpg
from dotenv import dotenv_values
url = dotenv_values('../../.env')['DATABASE_URL'].replace('postgresql+asyncpg', 'postgresql')
async def main():
    c = await asyncpg.connect(url, statement_cache_size=0)
    print('now', await c.fetchval('select now()'))
    for r in await c.fetch("""select w.slug, i.kind, i.health, i.success_streak, i.failure_streak, i.last_probe_at, i.next_probe_at, i.probe_lease_until
        from ba.integrations i join ba.workspaces w on w.id=i.workspace_id where w.slug in ('northline','sbx-3b2105f3') or w.slug like 'qa-live%'"""):
        print(dict(r))
    pc = [x['column_name'] for x in await c.fetch("select column_name from information_schema.columns where table_schema='ba' and table_name='probes'")]
    print(pc)
    for r in await c.fetch("select * from ba.probes order by 1 desc limit 0"): pass
    await c.close()
asyncio.run(main())
